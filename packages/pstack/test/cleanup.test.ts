import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { action, actionName, actionRef } from "@niwa-labs/niwa/core";
import { BUILTIN_WORKFLOW, SCRIPT_PACKAGE, plugin } from "@niwa-labs/niwa/plugin";
import { createNiwa, eventually, git, tempHome, workflow } from "@niwa-labs/niwa/testing";
import { z } from "zod";

import { UNGATED, gatedOf, scriptOf } from "../src/catalog.ts";
import { pstackPlugin } from "../src/plugin.ts";
import { GO, goDigest } from "../src/policy.ts";
import { pstackSeat } from "../src/routing.ts";
import {
  ROLES,
  builtins,
  commitFile,
  defaultAnswers,
  gitIn,
  pstackHost,
  recordsOf,
  registeredAll,
} from "./support.ts";
import type { PstackHost } from "./support.ts";

const hosts: PstackHost[] = [];
afterEach(async () => {
  for (const one of hosts.splice(0)) await one.close();
}, 30_000);

async function runBuiltin(made: PstackHost, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const all = await builtins(made.host);
  const ended = (await made.host.call("workflow.start" as never, {
    id: all[name]!.id,
    args: { ...made.fixture, task: "Fix README billing text.", ...args },
    wait: true,
    timeoutMs: 90_000,
  } as never)) as {
    state: string;
    outcome?: { status: string; result?: unknown; error?: { message: string } };
    reason?: string;
  };
  if (ended.outcome?.status !== "done") {
    throw new Error(`${name} did not finish: ${JSON.stringify(ended).slice(0, 2000)}`);
  }
  return ended.outcome.result;
}

test("delivery playbooks honor on-land, keep, always, dirty, and blocked cleanup policies", async () => {
  const made = await pstackHost({ onlyBuiltins: ["bug-fix"], benny: false });
  hosts.push(made);
  await registeredAll(made.host, 1);

  // 1. Default ("on-land") removes checkout after verified PR publication while keeping the branch ref.
  made.harnesses.answers = defaultAnswers(made);
  const verified = await runBuiltin(made, "bug-fix");
  expect(verified.status).toBe("verified");
  expect(existsSync(verified.worktree)).toBe(false);
  expect(gitIn(made.repo, "rev-parse", verified.head)).toBe(verified.head);
  const removedRecords = await recordsOf(made.host, "git.worktree.removed");
  expect(removedRecords).toHaveLength(1);
  expect(removedRecords[0]?.data).toMatchObject({ forced: false, branchKept: true });

  // 2. Explicit cleanup: "keep" retains the checkout even after verified PR publication.
  const kept = await runBuiltin(made, "bug-fix", { cleanup: "keep" });
  expect(kept.status).toBe("verified");
  expect(existsSync(kept.worktree)).toBe(true);

  // 3. Dirty checkout at completion is retained under "on-land" (never discards untracked files).
  const baseAnswers = defaultAnswers(made);
  made.harnesses.answers = {
    ...baseAnswers,
    "*:verify-live": async (call) => {
      writeFileSync(join(call.cwd!, "debug-untracked.log"), "keep me\n");
      return await baseAnswers["*:verify-live"]!(call);
    },
  };
  const dirty = await runBuiltin(made, "bug-fix", { cleanup: "on-land" });
  expect(dirty.status).toBe("verified");
  expect(existsSync(dirty.worktree)).toBe(true);
  expect(existsSync(join(dirty.worktree, "debug-untracked.log"))).toBe(true);

  // 4. Unverified PR (verifier fails) is retained under "on-land", removed under "always".
  made.harnesses.answers = {
    ...defaultAnswers(made),
    "*:verify-live": () => ({ outcome: "fail", evidence: "surface check failed" }),
  };
  const unverifiedKept = await runBuiltin(made, "bug-fix", { cleanup: "on-land" });
  expect(unverifiedKept.status).toBe("unverified");
  expect(existsSync(unverifiedKept.worktree)).toBe(true);

  const unverifiedRemoved = await runBuiltin(made, "bug-fix", { cleanup: "always" });
  expect(unverifiedRemoved.status).toBe("unverified");
  expect(existsSync(unverifiedRemoved.worktree)).toBe(false);

  // 5. Blocked run (before PR open) is retained under "on-land" and removed under "always".
  const listIds = async () =>
    ((await made.host.call("git.worktree.list" as never, { repo: made.repo } as never)) as {
      items: Array<{ id: string; path: string }>;
    }).items;
  made.harnesses.answers = {
    ...defaultAnswers(made),
    "bug-fix:frame": () => ({
      kind: "confirmed",
      repro: "No failure",
      cause: "None",
      evidence: "None",
      history: "None",
      surface: "CLI",
      driver: "sh",
      crossesBoundary: false,
      replay: { command: "true", failingSignal: "never-printed" },
      regression: { kind: "skip", reason: "none" },
    }),
  };
  const beforeBlocked = new Set((await listIds()).map((w) => w.id));
  const blockedKept = await runBuiltin(made, "bug-fix", { cleanup: "on-land" });
  expect(blockedKept.status).toBe("blocked");
  const afterBlockedKept = (await listIds()).filter((w) => !beforeBlocked.has(w.id));
  expect(afterBlockedKept).toHaveLength(1);
  expect(existsSync(afterBlockedKept[0]!.path)).toBe(true);

  const beforeAlwaysBlocked = new Set((await listIds()).map((w) => w.id));
  const blockedRemoved = await runBuiltin(made, "bug-fix", { cleanup: "always" });
  expect(blockedRemoved.status).toBe("blocked");
  const afterAlwaysBlocked = (await listIds()).filter((w) => !beforeAlwaysBlocked.has(w.id));
  expect(afterAlwaysBlocked).toHaveLength(0);
}, 180_000);

test("host default cleanup policy is exposed by pstack.seat, overridable per run, and forwarded by entry", async () => {
  const made = await pstackHost({ onlyBuiltins: ["entry", "bug-fix"], benny: false, cleanup: "keep" });
  hosts.push(made);
  await registeredAll(made.host, 2);
  made.harnesses.answers = defaultAnswers(made);

  const pinned = await made.host.call(pstackSeat, { playbook: "bug-fix", attempt: 1 });
  expect(pinned.cleanup).toBe("keep");

  // Omitted input inherits host default ("keep").
  const inherited = await runBuiltin(made, "bug-fix");
  expect(inherited.status).toBe("verified");
  expect(existsSync(inherited.worktree)).toBe(true);

  // Explicit input overrides host default ("on-land").
  const overridden = await runBuiltin(made, "bug-fix", { cleanup: "on-land" });
  expect(overridden.status).toBe("verified");
  expect(existsSync(overridden.worktree)).toBe(false);

  // Entry forwards explicit cleanup policy to the launched child playbook.
  const all = await builtins(made.host);
  const viaEntry = (await made.host.call("workflow.start" as never, {
    id: all["entry"]!.id,
    args: {
      ...made.fixture,
      request: "Fix README billing text.",
      playbook: "bug-fix",
      cleanup: "on-land",
    },
    wait: true,
    timeoutMs: 90_000,
  } as never)) as { outcome?: { status: string; result?: { status: string; result?: { worktree: string; status: string } } } };
  expect(viaEntry.outcome?.status).toBe("done");
  expect(viaEntry.outcome?.result?.status).toBe("ran");
  expect(viaEntry.outcome?.result?.result?.status).toBe("verified");
  expect(existsSync(viaEntry.outcome!.result!.result!.worktree)).toBe(false);
}, 180_000);

test("shipping cleans up bound worktree on confirmed merge under on-land, retains under keep or dirty, and ignores cleanup refusal", async () => {
  const temp = await tempHome();
  const home = join(temp.path, "home");
  const root = realpathSync(temp.path);
  const repoPath = join(root, "repo");
  const host = createNiwa({ home });
  const forgeRoot = realpathSync(join(dirname(fileURLToPath(import.meta.resolve("@niwa-labs/niwa-forge/records"))), ".."));
  const shippingFile = scriptOf("shipping");
  const project = { host: "forge.example.invalid", path: "team/app" };
  const author = { kind: "session" as const, harness: "author", id: "s-author" };

  interface FakePr {
    number: number;
    branch: string;
    base: string;
    head: string;
    state: "open" | "merged";
    mergeSha?: string;
    worktree: { id: string; path: string; branch: string; repo: string };
  }
  const prs = new Map<number, FakePr>();

  try {
    symlinkSync(realpathSync(join(import.meta.dir, "..", "node_modules")), join(temp.path, "node_modules"), "dir");
    mkdirSync(repoPath);
    gitIn(repoPath, "init", "-q", "-b", "main");
    commitFile(repoPath, "README.md", "base\n");

    const procRun = actionRef("proc.run", {
      description: "Run git in a worktree",
      input: z.looseObject({ cmd: z.array(z.string()).min(1), cwd: z.string().min(1) }),
      output: z.any(),
      target: (input) => input.cwd,
    });

    host.use(
      git({ cleanup: false }),
      plugin("shipping-cleanup-fixture", (api) => {
        api.offer(SCRIPT_PACKAGE, { name: "@niwa-labs/niwa-forge", root: forgeRoot });
        api.offer(BUILTIN_WORKFLOW, { name: "shipping", description: "Shipping test", file: shippingFile });
        api.action(
          action(procRun, {
            recovery: "repeat",
            effect: "write",
            world: "local",
            run: ({ cmd, cwd }) => {
              const ran = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
              return {
                outcome: "exited",
                exit: ran.exitCode,
                durationMs: 1,
                tail: Buffer.concat([ran.stdout, ran.stderr]).toString(),
                truncated: false,
              };
            },
          }),
        );
        api.action(
          action("pstack.seat", {
            description: "Stub seats",
            input: z.looseObject({}),
            output: z.any(),
            recovery: "repeat",
            effect: "read",
            world: "niwa",
            run: () => ({ ...ROLES, seatId: "seat-1", cleanup: "on-land" }),
          }),
        );
        api.action(
          action("plan.get", {
            description: "Stub plan",
            input: z.looseObject({ of: z.string() }),
            output: z.any(),
            recovery: "repeat",
            effect: "read",
            world: "niwa",
            run: ({ of }) => ({
              of,
              rev: 1,
              goal: "Ship",
              items: [1, 2, 3, 4].map((n) => ({ id: `n${n}`, text: `Change ${n}`, state: "open" })),
            }),
          }),
        );
        api.action(
          action("evidence.list", {
            description: "Stub owner go",
            input: z.looseObject({ subject: z.string() }),
            output: z.any(),
            recovery: "repeat",
            effect: "read",
            world: "niwa",
            run: ({ subject }) => {
              const node = subject.split("/").at(-1)!;
              return {
                items: [
                  {
                    id: `go-${node}`,
                    author: { kind: "owner" },
                    claim: {
                      kind: "verdict",
                      name: GO,
                      outcome: "pass",
                      sha: goDigest({ of: "ship-plan", rev: 1 }, node, `${project.host}/${project.path}`),
                    },
                  },
                ],
              };
            },
          }),
        );
        api.action(
          action("evidence.attest", {
            description: "Stub attest",
            input: z.any(),
            output: z.any(),
            recovery: "repeat",
            effect: "record",
            world: "niwa",
            run: () => ({}),
          }),
        );
        api.action(
          action("evidence.covers", {
            description: "Stub covers",
            input: z.any(),
            output: z.any(),
            recovery: "repeat",
            effect: "read",
            world: "niwa",
            run: () => ({ covered: true }),
          }),
        );
        api.action(
          action("pstack.pr.binding", {
            description: "Bound PR worktree",
            input: z.looseObject({ number: z.number(), head: z.string() }),
            output: z.any(),
            recovery: "repeat",
            effect: "read",
            world: "niwa",
            run: ({ number, head }) => {
              const found = prs.get(number);
              if (!found || found.head !== head) return {};
              return { binding: { author, worktree: found.worktree } };
            },
          }),
        );
        api.action(
          action("forge.pr.read", {
            description: "Read fake PR",
            input: z.looseObject({ repo: z.object({ host: z.string(), path: z.string() }), number: z.number(), landing: z.boolean().optional() }),
            output: z.any(),
            target: ({ repo }) => `${repo.host}/${repo.path}`,
            recovery: "repeat",
            effect: "read",
            world: "external",
            run: ({ number, landing }) => {
              const found = prs.get(number)!;
              const targetSha = gitIn(repoPath, "rev-parse", "main");
              return {
                state: found.state,
                head: found.head,
                base: found.base,
                branch: found.branch,
                autoMerge: false,
                ...(found.mergeSha ? { mergeSha: found.mergeSha } : {}),
                ...(landing
                  ? {
                      landing: {
                        targetSha,
                        conditionalMerge: true,
                        pipelines: [
                          { pr: number, pipeline: number * 10 + 1, kind: "head", state: "success", sourceSha: found.head },
                          {
                            pr: number,
                            pipeline: number * 10 + 2,
                            kind: "merge-result",
                            state: "success",
                            sourceSha: found.head,
                            targetSha,
                            mergeSha: found.head,
                          },
                        ],
                      },
                    }
                  : {}),
              };
            },
          }),
        );
        api.action(
          action("forge.pipeline.read", {
            description: "Stub pipeline read",
            input: z.looseObject({ repo: z.object({ host: z.string(), path: z.string() }) }),
            output: z.any(),
            target: ({ repo }) => `${repo.host}/${repo.path}`,
            recovery: "repeat",
            effect: "read",
            world: "external",
            run: () => ({ items: [] }),
          }),
        );
        api.action(
          action("forge.pr.merge", {
            description: "Merge PR into main",
            input: z.looseObject({ repo: z.object({ host: z.string(), path: z.string() }), number: z.number(), expectHead: z.string() }),
            output: z.any(),
            target: ({ repo, number }) => `${repo.host}/${repo.path}/pr/${String(number)}`,
            recovery: "repeat",
            effect: "write",
            world: "external",
            run: ({ number, expectHead }) => {
              const found = prs.get(number)!;
              gitIn(repoPath, "merge", "-q", "--no-edit", expectHead);
              const sha = gitIn(repoPath, "rev-parse", "main");
              found.state = "merged";
              found.mergeSha = sha;
              return { outcome: "merged", sha, externalId: String(number) };
            },
          }),
        );
      }),
      workflow(),
    );
    await host.serve();

    let shippingId: string | undefined;
    await eventually(async () => {
      const listed = (await host.call(actionName("workflow.list"), { limit: 50 })) as {
        items: Array<{ id: string; builtin?: { name: string } }>;
      };
      shippingId = listed.items.find((i) => i.builtin?.name === "shipping")?.id;
      return shippingId !== undefined;
    }, 10_000, "shipping workflow did not register");

    const makePr = async (number: number, file: string, fakeMissingId?: string) => {
      const wt = (await host.call(actionName("git.worktree.create"), {
        repo: repoPath,
        base: "main",
        description: `PR ${number}`,
      })) as { id: string; path: string; branch: string; repo: string };
      const head = commitFile(wt.path, file, `${file}\n`);
      prs.set(number, {
        number,
        branch: wt.branch,
        base: "main",
        head,
        state: "open",
        worktree: fakeMissingId ? { ...wt, id: fakeMissingId } : wt,
      });
      return { wt, head };
    };

    const baseArgs = {
      task: "Ship stack",
      repo: { ...project, local: repoPath },
      worktrees: join(realpathSync(home), "worktrees"),
      base: "main",
      plan: "ship-plan",
    };

    // (a) Confirmed merge under default "on-land" removes bound worktree checkout and preserves branch ref.
    const pr1 = await makePr(1, "one.txt");
    const res1 = (await host.call(actionName("workflow.start"), {
      id: shippingId,
      args: { ...baseArgs, prs: [{ number: 1, nodes: ["n1"] }] },
      wait: true,
      timeoutMs: 30_000,
    })) as { outcome?: { status: string; result?: any } };
    expect(res1.outcome?.status).toBe("done");
    expect(res1.outcome?.result).toMatchObject({
      status: "landed",
      prs: [{ outcome: "merged", pr: 1, cleanup: { id: pr1.wt.id, policy: "on-land", removed: true } }],
    });
    expect(existsSync(pr1.wt.path)).toBe(false);
    expect(gitIn(repoPath, "rev-parse", pr1.head)).toBe(pr1.head);
    gitIn(repoPath, "merge-base", "--is-ancestor", pr1.head, "main");

    // (b) Confirmed merge under "keep" retains the bound worktree checkout.
    const pr2 = await makePr(2, "two.txt");
    const res2 = (await host.call(actionName("workflow.start"), {
      id: shippingId,
      args: { ...baseArgs, cleanup: "keep", prs: [{ number: 2, nodes: ["n2"] }] },
      wait: true,
      timeoutMs: 30_000,
    })) as { outcome?: { status: string; result?: any } };
    expect(res2.outcome?.status).toBe("done");
    expect(res2.outcome?.result).toMatchObject({
      status: "landed",
      prs: [{ outcome: "merged", pr: 2, cleanup: { id: pr2.wt.id, policy: "keep", removed: false, retainedReason: "policy-keep" } }],
    });
    expect(existsSync(pr2.wt.path)).toBe(true);

    // (c) Confirmed merge with a dirty bound worktree retains it under "on-land" and still succeeds.
    const pr3 = await makePr(3, "three.txt");
    writeFileSync(join(pr3.wt.path, "local-notes.txt"), "do not delete\n");
    const res3 = (await host.call(actionName("workflow.start"), {
      id: shippingId,
      args: { ...baseArgs, cleanup: "on-land", prs: [{ number: 3, nodes: ["n3"] }] },
      wait: true,
      timeoutMs: 30_000,
    })) as { outcome?: { status: string; result?: any } };
    expect(res3.outcome?.status).toBe("done");
    expect(res3.outcome?.result).toMatchObject({
      status: "landed",
      prs: [{ outcome: "merged", pr: 3, cleanup: { id: pr3.wt.id, policy: "on-land", removed: false, retainedReason: "dirty" } }],
    });
    expect(existsSync(join(pr3.wt.path, "local-notes.txt"))).toBe(true);

    // (d) Cleanup refusal (unknown/missing worktree id) never fails an already-confirmed merge.
    await makePr(4, "four.txt", "wt-missing-999999");
    const res4 = (await host.call(actionName("workflow.start"), {
      id: shippingId,
      args: { ...baseArgs, cleanup: "on-land", prs: [{ number: 4, nodes: ["n4"] }] },
      wait: true,
      timeoutMs: 30_000,
    })) as { outcome?: { status: string; result?: any } };
    expect(res4.outcome?.status).toBe("done");
    expect(res4.outcome?.result).toMatchObject({
      status: "landed",
      prs: [{ outcome: "merged", pr: 4, cleanup: { id: "wt-missing-999999", policy: "on-land", removed: false } }],
    });
  } finally {
    await host.close();
    await temp.cleanup();
  }
}, 60_000);

test("pstackPlugin rejects an invalid cleanup policy option", () => {
  expect(() => pstackPlugin({ roles: ROLES, cleanup: "invalid" as never })).toThrow();
});

test("all built-in playbooks register cleanly and pass workflow.check", async () => {
  const made = await pstackHost();
  hosts.push(made);
  const expectedCount = gatedOf(true).length + UNGATED.length;
  await registeredAll(made.host, expectedCount);
  const all = await builtins(made.host);
  expect(Object.keys(all)).toHaveLength(expectedCount);
}, 120_000);

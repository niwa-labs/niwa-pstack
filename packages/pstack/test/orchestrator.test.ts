import { afterEach, expect, test } from "bun:test";

import { builtins, defaultAnswers, pstackHost, registeredAll } from "./support.ts";
import type { PstackHost } from "./support.ts";

const hosts: PstackHost[] = [];
afterEach(async () => {
  for (const one of hosts.splice(0)) await one.close();
}, 30_000);

async function startEntry(made: PstackHost, args: Record<string, unknown>, wait = true) {
  const listed = await builtins(made.host);
  return await made.asOwner("workflow.start", {
    id: listed["entry"]!.id,
    args: { ...made.fixture, ...args },
    ...(wait ? { wait: true, timeoutMs: 60_000 } : {}),
  }) as { run: string; state?: string; reason?: string; outcome?: { status: string; result?: any } };
}

test("Entry orchestrator supports reframe-first, noProse modifier, dryRun, and direct playbook launch", async () => {
  const made = await pstackHost({
    benny: false,
    onlyBuiltins: ["entry", "reframe", "no-prose", "statechart", "investigation"],
  });
  hosts.push(made);
  await registeredAll(made.host, 5);
  const base = defaultAnswers(made);
  made.harnesses.answers = base;

  // 1. reframe: true runs /reframe first and feeds the rewritten description into routing, with dryRun preview.
  const dry = await startEntry(made, {
    request: "The settings page saves some fields right away and others on submit.",
    reframe: true,
    noProse: true,
    dryRun: true,
  });
  expect(dry.outcome?.status).toBe("done");
  expect(dry.outcome?.result).toMatchObject({
    status: "planned",
    playbook: "investigation",
    reframed: { status: "reframed", ambiguous: true },
  });
  expect(dry.outcome?.result.task).toContain("no-prose discipline");
  const routePrompt = made.harnesses.of("entry:route")[0]?.prompt ?? "";
  expect(routePrompt).toContain("unit-of-work commit boundary");
  expect(routePrompt).toContain("no-prose mode");
  // dryRun did not execute the investigation child run.
  expect(made.harnesses.of("investigation:trace")).toHaveLength(0);

  // 2. Direct playbook launch skips entry:route and runs statechart with typed `more` fields.
  const direct = await startEntry(made, {
    request: "Draw the checkout statechart",
    playbook: "statechart",
    more: { mode: "tla" },
  });
  expect(direct.outcome?.status).toBe("done");
  expect(direct.outcome?.result).toMatchObject({
    status: "ran",
    playbook: "statechart",
    result: { status: "checked", mode: "tla", verdict: "clean" },
  });
  expect(made.harnesses.of("entry:route")).toHaveLength(1);

  // 3. Direct playbook launch validates cross-field invariants with clear field error messages.
  const badDirect = await startEntry(made, {
    request: "Bad Lean args",
    playbook: "statechart",
    more: { mode: "lean", file: "Proof.lean", config: "Spec.cfg" },
  });
  expect(badDirect.state).toBe("paused");
  expect(badDirect.reason).toContain("Invalid fields for statechart");
  expect(badDirect.reason).toContain("--config applies only to TLA+ specs");
  expect(badDirect.reason).toContain("Lean 4 mode requires a target theorem name");
}, 90_000);

test("Entry orchestrator confirm gate supports proceed, inline reframe loop, and cancel", async () => {
  const made = await pstackHost({
    benny: false,
    onlyBuiltins: ["entry", "reframe", "investigation"],
  });
  hosts.push(made);
  await registeredAll(made.host, 3);
  made.harnesses.answers = defaultAnswers(made);

  // 1. Cancel at confirmation stops cleanly without running the child playbook.
  const cancelStarted = await startEntry(made, { request: "Explain README", confirm: true }, false);
  await made.answer(cancelStarted.run, ["cancel"]);
  const cancelled = await made.asOwner("workflow.wait", { run: cancelStarted.run, timeoutMs: 30_000 }) as {
    outcome?: { status: string; result?: any };
  };
  expect(cancelled.outcome).toMatchObject({
    status: "done",
    result: { status: "cancelled", playbook: "investigation", reason: "Owner declined launch" },
  });
  expect(made.harnesses.of("investigation:trace")).toHaveLength(0);

  // 2. Choosing "reframe" at confirmation runs /reframe, re-routes, asks confirmation again, then proceeds.
  const reframeStarted = await startEntry(made, { request: "Settings page feels broken", confirm: true }, false);
  await made.answer(reframeStarted.run, ["reframe"]);
  await made.answer(reframeStarted.run, ["proceed"]);
  const completed = await made.asOwner("workflow.wait", { run: reframeStarted.run, timeoutMs: 60_000 }) as {
    outcome?: { status: string; result?: any };
  };
  expect(completed.outcome).toMatchObject({
    status: "done",
    result: {
      status: "ran",
      playbook: "investigation",
      reframed: { status: "reframed" },
      result: { status: "answered" },
    },
  });
}, 90_000);

test("entry and its child choose named profiles directly from the same owner fields", async () => {
  const routed: string[] = [];
  const made = await pstackHost({
    benny: false, onlyBuiltins: ["entry", "investigation"],
    routing: {
      profiles: {
        economical: { harness: "lead", description: "Owner-limited", vendor: "a" },
        careful: { harness: "reviewer", description: "Independent check", vendor: "b" },
      },
      route(ctx) {
        if (ctx.role === "author") return { harness: "author", vendor: "a" };
        if (ctx.role !== "lead") return "careful";
        routed.push(ctx.playbook);
        return ctx.complexity === "hard" && ctx.budget === "small" && ctx.risk === "high" ? "economical" : "careful";
      },
    },
  });
  hosts.push(made);
  await registeredAll(made.host, 2);
  made.harnesses.answers = defaultAnswers(made);
  const started = await startEntry(made, { request: "Explain the README", complexity: "hard", budget: "small", risk: "high" });
  expect(started.outcome?.status).toBe("done");
  expect(routed).toEqual(["entry", "investigation"]);
  expect(made.harnesses.of("entry:route").map(call => call.profile)).toEqual(["economical"]);
  expect(made.harnesses.of("investigation:trace")[0]?.profile).toBe("economical");
}, 90_000);

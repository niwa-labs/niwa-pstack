// No prose: audit unstructured agent-facing markdown in scope, replace mechanically enforceable claims with executable
// code, types, lints, or tests, delete dead prose, and optionally prune surviving prose under 3-arm blinded ablation
// following the Eval playbook's blinding and cross-vendor grading hygiene.

import { vendorOf } from "@niwa-labs/niwa/flow";
import type { ScriptApi } from "@niwa-labs/niwa/script";

import { isRefusal } from "./lib/catalog.ts";
import { changeResult, changedSchema, titleOf } from "./lib/change.ts";
import { settleUnlandedWorktree, settleWorktree } from "./lib/cleanup.ts";
import { noProseFieldsSchema, playbookInput } from "./lib/inputs.ts";
import { deliver } from "./lib/lane.ts";
import { roles, seatOptions, stepTag, withTask } from "./lib/script.ts";
import { brief } from "./lib/texts.ts";
import evalText from "./texts/eval.json";
import text from "./texts/no-prose.json";

declare const workflow: ScriptApi["workflow"];
declare const z: ScriptApi["z"];

const claimClass = z.enum(["restates-code-or-types", "mechanically-enforceable", "irreducible-judgment"]);

const auditedFile = z.strictObject({
  path: z.string().trim().min(1).max(400),
  bytesBefore: z.number().int().nonnegative(),
  claims: z.array(z.strictObject({
    claim: z.string().trim().min(1).max(600),
    classification: claimClass,
    action: z.enum(["delete", "encode", "keep-guardrail", "ablate"]),
    enforcer: z.string().trim().min(1).max(400).optional(),
  })).max(50),
});

const inventorySchema = z.strictObject({
  files: z.array(auditedFile).max(100),
  totalBytesBefore: z.number().int().nonnegative(),
  survivingProseCount: z.number().int().nonnegative(),
  earlyStop: z.boolean(),
  earlyStopReason: z.string().trim().min(1).max(600).optional(),
  summary: z.string().trim().min(1).max(4000),
  nextStepPointer: z.string().trim().min(1).max(600).optional(),
});

const conditionStats = z.strictObject({
  median: z.number().min(0).max(1),
  spread: z.number().min(0).max(1),
  probePassRate: z.number().min(0).max(1),
  bytes: z.number().int().nonnegative(),
});

const ablationSchema = z.strictObject({
  pruneRule: z.string().trim().min(1).max(1000),
  tasks: z.array(z.string().trim().min(1).max(400)).min(1).max(2),
  replicatesPerCondition: z.number().int().min(3).max(10),
  conditions: z.strictObject({
    A: conditionStats,
    B: conditionStats,
    C: conditionStats,
  }),
  unopenedDocs: z.array(z.string().trim().min(1).max(400)).max(50),
  leaks: z.array(z.string().trim().min(1).max(400)).max(50),
  pruned: z.array(z.string().trim().min(1).max(400)).max(50),
  encodedFailures: z.array(z.string().trim().min(1).max(400)).max(30),
  verdict: z.enum(["keep-A", "keep-B", "keep-C", "prune-all", "inconclusive"]),
  rationale: z.string().trim().min(1).max(4000),
});

export default workflow(
  {
    name: "pstack-no-prose",
    description: "Audit agent prose, encode checks, and ablate survivors",
    input: playbookInput().extend(noProseFieldsSchema().shape),
    output: z.strictObject({
      status: z.enum(["audited", "enforced", "ablated"]),
      mode: z.enum(["audit", "enforce", "ablate"]),
      files: z.array(auditedFile),
      totalBytesBefore: z.number().int().nonnegative(),
      survivingProseCount: z.number().int().nonnegative(),
      earlyStop: z.boolean(),
      summary: z.string(),
      nextStepPointer: z.string().optional(),
      delivery: changedSchema().optional(),
      ablation: ablationSchema.optional(),
    }),
    uses: [
      "pstack.seat",
      "pstack.author.options",
      "pstack.pr.bind",
      "session.start.*",
      "session.ask",
      "session.end",
      "git.worktree.create",
      "git.worktree.cleanup",
      "proc.run@{worktrees}/*",
      "forge.pr.ensure@{repo.host}/{repo.path}/pr/*",
      "forge.pr.read@{repo.host}/{repo.path}",
      "forge.pipeline.read@{repo.host}/{repo.path}",
      "evidence.attest",
      "evidence.covers",
      "evidence.list",
      "box.net@{repo.host}",
    ],
    phases: [
      { title: "Inventory", detail: "List agent-facing prose, measure bytes, and classify every claim" },
      { title: "Enforce", detail: "Encode enforceable rules into checks and delete dead prose" },
      { title: "Ablate", detail: "Evaluate surviving prose with 3-arm blinded ablation" },
      { title: "Report", detail: "Summarize byte delta, checks added, and prune decisions" },
    ],
  },
  async ({ task, repo, worktrees, base, scope, mode = "audit", pruneRule, complexity, risk, budget, cleanup }, niwa) => withTask(niwa, "no-prose", { complexity, risk, budget, cleanup }, async () => {
    const seats = await roles();
    const scopeNote = scope && scope.length > 0
      ? `Scope is restricted to these repository paths: ${scope.join(", ")}.`
      : "Scope is the repository root (AGENTS.md, CLAUDE.md, .cursor/rules/**, .cursor/skills/**, and architecture or spec docs).";

    niwa.phase("Inventory");
    const inventory = await niwa.ask(
      { ...seatOptions(seats.lead), mode: "ask", cwd: repo.local, schema: inventorySchema, key: "inventory" },
      brief(stepTag("no-prose", "inventory"), text, task, [
        "Work read-only. Do not edit any file.",
        scopeNote,
        "Inventory every unstructured agent-facing markdown file in scope, measure exact byte sizes before edits, and classify each claim individually into restates-code-or-types, mechanically-enforceable, or irreducible-judgment.",
        "Keep operational, runtime, and security guardrails until real enforcing code exists and passes verification.",
        "Set earlyStop: true when zero prose survives Step 2 or a single short file contains only concise unencodable operational/policy guardrails. For a multi-file audit with surviving prose, provide a brief nextStepPointer to Step 3.",
      ]),
    );

    if (mode === "audit" || (inventory.earlyStop && mode !== "enforce")) {
      niwa.phase("Report");
      return {
        status: "audited" as const,
        mode,
        files: inventory.files,
        totalBytesBefore: inventory.totalBytesBefore,
        survivingProseCount: inventory.survivingProseCount,
        earlyStop: inventory.earlyStop,
        summary: inventory.summary,
        ...(inventory.nextStepPointer === undefined ? {} : { nextStepPointer: inventory.nextStepPointer }),
      };
    }

    niwa.phase("Enforce");
    const willAblate = mode === "ablate" && !inventory.earlyStop && inventory.survivingProseCount > 0;
    const delivered = await deliver("enforce", {
      playbook: text,
      repo,
      base,
      worktrees,
      roles: seats,
      task,
      title: titleOf(`chore(docs): ${task}`),
      deferCleanup: willAblate,
      extra: [
        scopeNote,
        "Carry out Step 2 (Enforce first and delete dead prose):",
        "1. Delete claims that restate code, types, package scripts, or existing lint/compiler checks.",
        "2. Convert mechanically enforceable claims into types, typed APIs, lints whose error message names the replacement, or tests. Verify each new check fails on a real violation, then delete the replaced prose completely with zero duplicate prose left beside the check.",
        "3. Never delete operational, runtime, or security rules without verified enforcing code.",
        "4. Shrink always-on root files (AGENTS.md, CLAUDE.md) to concise survivors; keep task-specific judgment calls in on-demand skills or path-scoped rules.",
        `Inventory and classification: ${JSON.stringify(inventory)}`,
      ],
      verification: [
        "Verify every new type, lint, or test check fails on a real violation and passes on the fixed tree, and confirm no duplicate prose remains beside newly encoded checks.",
      ],
    });
    const delivery = changeResult(delivered);

    if (!willAblate) {
      niwa.phase("Report");
      return {
        status: "enforced" as const,
        mode,
        files: inventory.files,
        totalBytesBefore: inventory.totalBytesBefore,
        survivingProseCount: inventory.survivingProseCount,
        earlyStop: inventory.earlyStop,
        summary: inventory.summary,
        ...(inventory.nextStepPointer === undefined ? {} : { nextStepPointer: inventory.nextStepPointer }),
        delivery,
      };
    }

    niwa.phase("Ablate");
    const authorVendor = seats.author.vendor ?? vendorOf(seats.author.harness);
    const judgeSeat = [seats.judge, seats.reviewer, seats.verifier].find(
      (seat) => seat !== undefined && vendorOf(seat) !== authorVendor,
    ) ?? seats.reviewer;
    const rule = pruneRule ?? "Drop the larger text set unless its median beats the smaller set by at least 2 points with zero probe regressions.";
    let ablation: import("zod").z.output<typeof ablationSchema>;
    try {
      ablation = await niwa.ask(
        { ...seatOptions(judgeSeat), mode: "ask", cwd: delivery.worktree, schema: ablationSchema, key: "ablate" },
        brief(stepTag("no-prose", "ablate"), text, task, [
          "Execute Steps 3 and 4 (Blinded 3-arm ablation eval on surviving prose) using the Eval blinding and grading hygiene below.",
          `Pre-registered prune rule: ${rule}`,
          "Compare Condition A (full current instructions and skills), Condition B (domain-only instructions), and Condition C (minimal root instructions only, zero skills, zero extra docs) across at least 3 replicates per condition on clean isolated commits.",
          "Audit transcripts for actual file opens vs system-prompt presence and flag any cross-condition leaks. Grade blinded diffs only, counterbalance pairwise order, report medians/spreads/probe pass rates/bytes, delete every doc/rule/skill that misses the prune rule, and encode recurring failures as tests/types/lints.",
          `Eval blinding & grading rules:\n${evalText.text.trim()}`,
          `Inventory after Step 2: ${JSON.stringify({ inventory, pr: delivery.pr, head: delivery.head })}`,
        ]),
      );
    } catch (error) {
      if (isRefusal(error)) {
        await settleUnlandedWorktree(delivered.built.wt);
      }
      throw error;
    }
    if (delivered.verified) await settleWorktree(delivered.built.wt, { landed: true, expectedHead: delivered.pr.head });
    else await settleUnlandedWorktree(delivered.built.wt);

    niwa.phase("Report");
    return {
      status: "ablated" as const,
      mode,
      files: inventory.files,
      totalBytesBefore: inventory.totalBytesBefore,
      survivingProseCount: inventory.survivingProseCount,
      earlyStop: inventory.earlyStop,
      summary: inventory.summary,
      delivery,
      ablation,
    };
  }),
);

/**
 * The input every playbook takes, as a zod schema made with the script's own `z`: a schema is read before the
 * script runs, by a process that has `z` and nothing else of the script runtime.
 */

import type { ScriptApi } from "@niwa-labs/niwa/script";

import { BUDGET, CLEANUP_POLICIES, COMPLEXITY, RISK } from "../../task-profile.ts";

/** The zod of the script. */
export function zod(): ScriptApi["z"] {
  const found = (globalThis as unknown as { z?: ScriptApi["z"] }).z;
  if (found === undefined) throw new Error("pstack's scripts run inside a workflow script: z is not a global here");
  return found;
}

/** A repository: where the forge serves it, and the real path of the local clone. */
export function repoSchema() {
  const z = zod();
  return z.strictObject({
    host: z.string().min(1).describe("The host of the forge, gitlab.example.com"),
    path: z.string().min(1).describe("The path of the project on the forge, acme/billing"),
    local: z.string().min(1).describe("The real path of the local clone"),
  });
}

/** Only the caller supplies routing constraints, including the spending tier. */
export function taskFields() {
  const z = zod();
  return {
    complexity: z.enum(COMPLEXITY).optional(),
    risk: z.enum(RISK).optional(),
    budget: z.enum(BUDGET).optional(),
  };
}

/** Optional per-run worktree cleanup policy overriding the host default. */
export function cleanupField() {
  const z = zod();
  return {
    cleanup: z
      .enum(CLEANUP_POLICIES)
      .optional()
      .describe('Worktree cleanup policy after landing or completion (default "on-land")'),
  };
}

export function playbookInput() {
  const z = zod();
  return z.strictObject({
    ...taskFields(),
    ...cleanupField(),
    task: z.string().min(1).max(4000),
    repo: repoSchema(),
    worktrees: z.string().min(1).describe("The real path of the folder niwa keeps its worktrees in, <home>/worktrees"),
    base: z.string().min(1).default("main").describe("The trunk the changes land on"),
  });
}

export function evalId() {
  return zod().string().regex(/^[a-z][a-z0-9-]{0,30}$/);
}

/** Variant settings shared by the direct and routed Eval entry points. */
export function evalVariants() {
  const z = zod();
  const name = z.string().min(1);
  return z.record(evalId(), z.union([name, z.strictObject({
    harness: name, vendor: name.optional(), model: name.optional(), effort: name.optional(), ref: name.optional(),
  })]));
}

/** Experiment controls shared by direct and routed Eval entry points. */
export function evalControlsSchema() {
  const z = zod();
  return z.strictObject({
    variants: evalVariants(),
    control: evalId().optional().describe("Unmodified control arm key from variants for paired comparison"),
    trials: z.number().int().min(1).max(10).optional().describe("Independent trials per (variant, case) cell (default 1; use >= 2 when variance could flip the verdict)"),
    pairwiseSwap: z.boolean().optional().describe("Swap A/B presentation order across two judging passes and treat order flips as ties"),
    promoteThreshold: z.number().min(0).max(1).optional().describe("Preregistered minimum mean margin over control required to recommend promote"),
    includeBlindedPairs: z.boolean().optional().describe("Include anonymized baseline-vs-variant output pairs in the final report"),
  });
}

/** Optional grounding files shared by direct and routed Reframe entry points. */
export function reframeFieldsSchema() {
  const z = zod();
  return z.strictObject({
    files: z.array(z.string().min(1)).max(20).optional().describe("Repository-relative files to ground the reframing in"),
  });
}

/** Scope and execution mode shared by direct and routed No-prose entry points. */
export function noProseFieldsSchema() {
  const z = zod();
  return z.strictObject({
    scope: z.array(z.string().min(1)).max(30).optional().describe("Repository-relative directories or files to audit (defaults to repo root)"),
    mode: z.enum(["audit", "enforce", "ablate"]).optional().describe("audit (default, read-only), enforce (encode checks and prune dead prose in a PR lane), or ablate (also evaluate survivors with 3-arm blinded ablation)"),
    pruneRule: z.string().min(1).max(1000).optional().describe("Pre-registered ablation prune rule for surviving prose"),
  });
}

/** Mode and target inputs shared by direct and routed Statechart entry points. */
export function statechartFieldsSchema() {
  const z = zod();
  return z.strictObject({
    mode: z.enum(["auto", "tla", "lean"]).optional().describe("Check a TLA+ model, compile a Lean 4 proof, or auto-detect from file (default auto)"),
    file: z.string().min(1).optional().describe("Repository-relative .tla spec or .lean proof file"),
    theorem: z.string().min(1).optional().describe("Target Lean 4 theorem name or unique dotted suffix"),
    tactics: z.boolean().optional().describe("Show raw Lean tactic lines inside proof-tree boxes (Lean 4 only)"),
    config: z.string().min(1).optional().describe("TLC config file path (TLA+ only)"),
    view: z.string().min(1).optional().describe("Plain-English view module path"),
  });
}

// Statechart: check a TLA+ model with TLC or compile a Lean 4 proof into plain-English Mermaid charts (stateDiagram-v2
// for TLA+, lemma dependency flowchart and proof tree for Lean 4), audit findings, and soundness checks.

import type { ScriptApi } from "@niwa-labs/niwa/script";

import { playbookInput, statechartFieldsSchema } from "./lib/inputs.ts";
import { roles, seatOptions, stepTag, withTask } from "./lib/script.ts";
import { brief } from "./lib/texts.ts";
import text from "./texts/statechart.json";

declare const workflow: ScriptApi["workflow"];
declare const z: ScriptApi["z"];

const STANDARD_LEAN_AXIOMS = new Set(["propext", "Classical.choice", "Quot.sound"]);

const findingSchema = z.strictObject({
  kind: z.enum(["invariant-break", "deadlock", "property-break", "sorry", "error", "open", "axiom", "native"]),
  ruleOrNode: z.string().trim().min(1).max(300),
  path: z.array(z.string().trim().min(1).max(400)).max(50),
  detail: z.string().trim().min(1).max(1000),
  replayed: z.boolean().optional(),
});

const leanAxiomsSchema = z.strictObject({
  standard: z.array(z.string().trim().min(1)).max(20),
  custom: z.array(z.string().trim().min(1)).max(50),
  native: z.array(z.string().trim().min(1)).max(50),
});

const framePlanSchema = z.strictObject({
  target: z.string().trim().min(1).max(400),
  rulesOrGoals: z.array(z.string().trim().min(1).max(400)).min(1).max(20),
  toolchainNote: z.string().trim().min(1).max(600),
  isolationNote: z.string().trim().min(1).max(600),
});

const checkResultSchema = z.strictObject({
  verdict: z.enum(["clean", "findings", "error"]),
  charts: z.strictObject({
    statechart: z.string().min(1).optional(),
    lemmas: z.string().min(1).optional(),
    proof: z.string().min(1).optional(),
  }),
  findings: z.array(findingSchema).max(50),
  axioms: leanAxiomsSchema.optional(),
  hiddenLemmas: z.array(z.string().trim().min(1)).max(100).default([]),
  hiddenSteps: z.array(z.string().trim().min(1)).max(100).default([]),
  omitted: z.string().trim().min(1).max(1000).optional(),
  report: z.string().trim().min(1).max(12_000),
});

export default workflow(
  {
    name: "pstack-statechart",
    description: "Check a TLA+ model or Lean 4 proof and draw Mermaid charts",
    input: playbookInput().extend(statechartFieldsSchema().shape),
    output: z.strictObject({
      status: z.literal("checked"),
      mode: z.enum(["tla", "lean"]),
      verdict: z.enum(["clean", "findings", "error"]),
      exitCode: z.union([z.literal(0), z.literal(1), z.literal(2)]),
      charts: z.strictObject({
        statechart: z.string().optional(),
        lemmas: z.string().optional(),
        proof: z.string().optional(),
      }),
      findings: z.array(findingSchema),
      axioms: leanAxiomsSchema.optional(),
      hiddenLemmas: z.array(z.string()),
      hiddenSteps: z.array(z.string()),
      omitted: z.string().optional(),
      report: z.string(),
      regenerateCommand: z.string(),
    }),
    uses: ["pstack.seat", "session.start.*", "proc.run@{repo.local}"],
    phases: [
      { title: "Frame", detail: "Resolve TLA+ or Lean 4 mode, toolchain rules, and invariants" },
      { title: "Check", detail: "Check model or elaborate Lean 4 proof and build Mermaid charts" },
      { title: "Report", detail: "Enforce soundness rules and return charts and audit findings" },
    ],
  },
  async ({ task, repo, mode = "auto", file, theorem, tactics = false, config, view, complexity, risk, budget }, niwa) => withTask(niwa, "statechart", { complexity, risk, budget }, async () => {
    const resolvedMode: "tla" | "lean" = mode !== "auto"
      ? mode
      : (file?.endsWith(".lean") || theorem !== undefined ? "lean" : "tla");

    // Enforce upstream CLI flag contracts before starting any model session.
    if (resolvedMode === "lean") {
      if (config !== undefined) throw new Error("--config applies only to TLA+ specs");
      if (file === undefined || !file.endsWith(".lean")) throw new Error("Lean 4 mode requires a .lean file");
      if (theorem === undefined) throw new Error("Lean 4 mode requires a target theorem name or unique dotted suffix");
    } else if (tactics) {
      throw new Error("--tactics applies only to Lean 4 proofs");
    }

    const seats = await roles();

    niwa.phase("Frame");
    const plan = await niwa.ask(
      { ...seatOptions(seats.lead), mode: "ask", cwd: repo.local, schema: framePlanSchema, key: "frame" },
      brief(stepTag("statechart", "frame"), text, task, [
        "Work read-only in the repository. Keep scratch files and Lake `.lake/` artifacts outside the repository checkout.",
        `Resolved mode: ${resolvedMode}. Inputs: ${JSON.stringify({ file, theorem, tactics, config, view })}.`,
        resolvedMode === "lean"
          ? "Inspect the target .lean file, theorem declaration (refuse unsafe declarations or non-theorem definitions), and any lean-toolchain (Lean v4.34.1 pin or standalone). Plan plain-English lemma dependency and proof tree charts."
          : "Identify every rule the operator cares about as a TLA+ INVARIANT, design disjunction Next actions and a no-op end-state action so valid end states do not deadlock, and plan a <= 20 arrow plain-English view.",
      ]),
    );

    niwa.phase("Check");
    const checked = await niwa.ask(
      { ...seatOptions(seats.lead), mode: "ask", cwd: repo.local, schema: checkResultSchema, key: "check" },
      brief(stepTag("statechart", "check"), text, task, [
        "Work read-only on the repository checkout; run any TLC or Lean checks in a temporary scratch directory outside the checkout.",
        `Mode: ${resolvedMode}. Plan: ${JSON.stringify(plan)}. Inputs: ${JSON.stringify({ file, theorem, tactics, config, view })}.`,
        resolvedMode === "lean"
          ? [
              "Compile the Lean 4 proof into plain-English Mermaid flowcharts:",
              "- charts.lemmas: theorem dependency `flowchart TD` (<= 60 nodes, legend noting `Arrows mean uses`, solid edges vs dotted `via def` edges, thick edges on shortest unproven paths).",
              `- charts.proof: optional tactic proof tree \`flowchart TD\` (<= 40 blocks, plain-English case tags for mp/mpr/inl/inr/zero/succ/nil/cons/true/false; ${tactics ? "include raw Lean tactic lines inside boxes" : "omit raw tactic scripts and show claims, new local assumptions, invoked lemmas, and outcomes"}).`,
              "- Populate axioms (standard vs custom vs native_decide/Lean.ofReduceBool), every unproven path (sorry, failing step, open goal, custom axiom, native code), and any hidden clean supporting lemmas.",
              "- Soundness rules: NEVER hide the target theorem, sorry, failing step, custom axiom, native node, or any lemma that depends on an unproven gap or custom axiom. Never mark an unproven branch green.",
            ].join("\n")
          : [
              "Check the TLA+ model and generate a plain-English Mermaid `stateDiagram-v2` (charts.statechart) within the 500-state chart budget and <= 20 arrows.",
              "- List every broken invariant with its operator sentence and shortest numbered bug path from the report, and replay each bug path against the real code (set replayed: true when confirmed against real code).",
              "- List any hidden steps in hiddenSteps and what the model omits in omitted.",
            ].join("\n"),
      ]),
    );

    niwa.phase("Report");
    // Enforce Lean 4 soundness boundaries deterministically so a view or summary cannot mask gaps or non-standard axioms.
    if (resolvedMode === "lean") {
      const targetShort = theorem!.split(".").at(-1)!;
      const unsafeNodes = new Set<string>([
        theorem!,
        targetShort,
        ...(checked.axioms?.custom ?? []),
        ...(checked.axioms?.native ?? []),
        ...checked.findings.flatMap((finding) => [finding.ruleOrNode, ...finding.path]),
      ]);
      const illegalHide = checked.hiddenLemmas.find((lemma) => unsafeNodes.has(lemma));
      if (illegalHide !== undefined) {
        throw new Error(`Soundness violation: view attempted to hide target or unproven/axiom node "${illegalHide}"`);
      }
      const nonStandardInStandard = (checked.axioms?.standard ?? []).filter((ax) => !STANDARD_LEAN_AXIOMS.has(ax));
      if (nonStandardInStandard.length > 0) {
        checked.axioms = {
          standard: (checked.axioms?.standard ?? []).filter((ax) => STANDARD_LEAN_AXIOMS.has(ax)),
          custom: [...new Set([...(checked.axioms?.custom ?? []), ...nonStandardInStandard])],
          native: checked.axioms?.native ?? [],
        };
      }
    }

    const hasFindings = checked.findings.length > 0 ||
      (checked.axioms?.custom.length ?? 0) > 0 ||
      (checked.axioms?.native.length ?? 0) > 0;
    const verdict: "clean" | "findings" | "error" = checked.verdict === "error"
      ? "error"
      : hasFindings
        ? "findings"
        : "clean";
    const exitCode: 0 | 1 | 2 = verdict === "clean" ? 0 : verdict === "findings" ? 1 : 2;

    const regenerateCommand = resolvedMode === "lean"
      ? [
          "statechart",
          file!,
          theorem!,
          ...(view ? ["--view", view] : []),
          ...(tactics ? ["--tactics"] : []),
          "--out",
          "<new-out-dir>",
        ].join(" ")
      : [
          "statechart",
          file ?? "<SPEC.tla>",
          ...(config ? ["--config", config] : []),
          ...(view ? ["--view", view] : []),
          "--out",
          "<new-out-dir>",
        ].join(" ");

    return {
      status: "checked" as const,
      mode: resolvedMode,
      verdict,
      exitCode,
      charts: checked.charts,
      findings: checked.findings,
      ...(checked.axioms === undefined ? {} : { axioms: checked.axioms }),
      hiddenLemmas: checked.hiddenLemmas,
      hiddenSteps: checked.hiddenSteps,
      ...(checked.omitted === undefined ? {} : { omitted: checked.omitted }),
      report: checked.report,
      regenerateCommand,
    };
  }),
);

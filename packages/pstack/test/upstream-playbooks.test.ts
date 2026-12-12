import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";

import { builtins, defaultAnswers, pstackHost, registeredAll } from "./support.ts";
import type { PstackHost } from "./support.ts";

const hosts: PstackHost[] = [];
afterEach(async () => {
  for (const one of hosts.splice(0)) await one.close();
}, 30_000);

async function runPlaybook(made: PstackHost, name: string, args: Record<string, unknown>) {
  const listed = await builtins(made.host);
  return await made.asOwner("workflow.start", {
    id: listed[name]!.id,
    args: { ...made.fixture, ...args },
    wait: true,
    timeoutMs: 60_000,
  }) as { run: string; state: string; reason?: string; outcome?: { status: string; result?: any } };
}

test("Reframe disambiguates vague descriptions, returns 8-12 cited terms, neighboring fields, and rewritten prompt", async () => {
  const made = await pstackHost({ benny: false, onlyBuiltins: ["reframe"] });
  hosts.push(made);
  await registeredAll(made.host, 1);
  made.harnesses.answers = defaultAnswers(made);

  const ran = await runPlaybook(made, "reframe", {
    task: "The settings page saves some fields right away and others only on submit, and people lose edits.",
    files: ["README.md"],
  });
  expect(ran.outcome?.status).toBe("done");
  const result = ran.outcome?.result;
  expect(result).toMatchObject({
    status: "reframed",
    ambiguous: true,
    picked: { term: "split persistence semantics" },
    next: { playbook: "feature" },
  });
  expect(result.candidateProblems).toHaveLength(2);
  expect(result.terms).toHaveLength(8);
  expect(result.terms.every((t: { citation: { verified: boolean } }) => t.citation.verified === true)).toBe(true);
  expect(result.neighboringFields).toHaveLength(2);
  expect(made.harnesses.of("reframe:disambiguate")[0]?.prompt).toContain("README.md");
}, 60_000);

test("No-prose supports audit early-stop, boxed enforce lane, and 3-arm blinded ablation mode", async () => {
  const made = await pstackHost({ benny: false, onlyBuiltins: ["no-prose"] });
  hosts.push(made);
  await registeredAll(made.host, 1);
  const base = defaultAnswers(made);
  made.harnesses.answers = base;

  const audited = await runPlaybook(made, "no-prose", {
    task: "Audit agent-facing prose in README.md",
    scope: ["README.md"],
    mode: "audit",
  });
  expect(audited.outcome?.status).toBe("done");
  expect(audited.outcome?.result).toMatchObject({
    status: "audited",
    mode: "audit",
    earlyStop: true,
    totalBytesBefore: 21,
  });

  // Switch to non-early-stop inventory and run full enforce + 3-arm blinded ablation.
  made.harnesses.answers = {
    ...base,
    "no-prose:inventory": () => ({
      files: [{
        path: "AGENTS.md",
        bytesBefore: 400,
        claims: [
          { claim: "Run bun test before committing.", classification: "mechanically-enforceable", action: "encode", enforcer: "CI check" },
          { claim: "Prefer clear domain naming.", classification: "irreducible-judgment", action: "ablate" },
        ],
      }],
      totalBytesBefore: 400,
      survivingProseCount: 1,
      earlyStop: false,
      summary: "Found 1 enforceable claim and 1 surviving judgment call.",
      nextStepPointer: "Run Step 3 blinded ablation on surviving prose.",
    }),
  };

  const ablated = await runPlaybook(made, "no-prose", {
    task: "Prune bloated prose and ablate surviving rules",
    mode: "ablate",
    pruneRule: "Keep only if median beats minimal root by >= 0.2",
  });
  expect(ablated.outcome?.status).toBe("done");
  expect(ablated.outcome?.result).toMatchObject({
    status: "ablated",
    mode: "ablate",
    delivery: { status: "verified" },
    ablation: { verdict: "keep-C", replicatesPerCondition: 3 },
  });
  // Verify Eval blinding rules are handed directly to the ablation step.
  expect(made.harnesses.of("no-prose:ablate")[0]?.prompt).toContain("Non-negotiables for blinding");
}, 90_000);

test("Statechart supports Lean 4 proof compilation, classifies custom axioms, and enforces soundness and flag boundaries", async () => {
  const made = await pstackHost({ benny: false, onlyBuiltins: ["statechart"] });
  hosts.push(made);
  await registeredAll(made.host, 1);
  const base = defaultAnswers(made);

  // 1. Clean Lean 4 proof compilation with lemmas.mmd + proof.mmd + standard axioms only.
  made.harnesses.answers = {
    ...base,
    "statechart:frame": () => ({
      target: "Billing.balance_nonneg",
      rulesOrGoals: ["Prove balance remains non-negative across withdrawals"],
      toolchainNote: "Standalone Lean v4.34.1 file",
      isolationNote: "Elaborate in scratch directory outside checkout",
    }),
    "statechart:check": () => ({
      verdict: "clean",
      charts: {
        lemmas: "flowchart TD\n  target[\"Balance stays non-negative\\nbalance_nonneg\"] --> helper[\"Step preserves bound\\nstep_nonneg\"]\n",
        proof: "flowchart TD\n  root[\"Goal: 0 <= balance\"] --> c0[\"Case zero: Proven\"]\n",
      },
      findings: [],
      axioms: { standard: ["propext", "Classical.choice", "Quot.sound"], custom: [], native: [] },
      hiddenLemmas: ["Nat.zero_le"],
      hiddenSteps: [],
      report: "Closed proof using standard axioms only.",
    }),
  };

  const leanClean = await runPlaybook(made, "statechart", {
    task: "Compile the balance proof into Mermaid charts",
    mode: "lean",
    file: "Proofs/Billing.lean",
    theorem: "Billing.balance_nonneg",
    tactics: true,
  });
  expect(leanClean.outcome?.status).toBe("done");
  expect(leanClean.outcome?.result).toMatchObject({
    status: "checked",
    mode: "lean",
    verdict: "clean",
    exitCode: 0,
    hiddenLemmas: ["Nat.zero_le"],
  });
  expect(leanClean.outcome?.result.regenerateCommand).toContain("Proofs/Billing.lean Billing.balance_nonneg --tactics");

  // 2. Non-standard axiom reported as "standard" is caught and escalates verdict to findings (exit 1).
  made.harnesses.answers["statechart:check"] = () => ({
    verdict: "clean",
    charts: { lemmas: "flowchart TD\n  target --> magic_ax\n" },
    findings: [],
    axioms: { standard: ["propext", "Billing.unchecked_magic"], custom: [], native: [] },
    hiddenLemmas: [],
    hiddenSteps: [],
    report: "Reported clean despite custom axiom.",
  });
  const leanAxiom = await runPlaybook(made, "statechart", {
    task: "Audit axioms on Billing.balance_nonneg",
    mode: "lean",
    file: "Proofs/Billing.lean",
    theorem: "Billing.balance_nonneg",
  });
  expect(leanAxiom.outcome?.status).toBe("done");
  expect(leanAxiom.outcome?.result).toMatchObject({
    verdict: "findings",
    exitCode: 1,
    axioms: { standard: ["propext"], custom: ["Billing.unchecked_magic"], native: [] },
  });

  // 3. Soundness violation: hiding an unproven node or target theorem pauses/fails closed.
  made.harnesses.answers["statechart:check"] = () => ({
    verdict: "findings",
    charts: { lemmas: "flowchart TD\n  target --> gap_lemma\n" },
    findings: [{ kind: "sorry", ruleOrNode: "gap_lemma", path: ["Billing.balance_nonneg", "gap_lemma"], detail: "Unproven sorry" }],
    axioms: { standard: ["propext"], custom: [], native: [] },
    hiddenLemmas: ["gap_lemma"],
    hiddenSteps: [],
    report: "Has sorry.",
  });
  const unsound = await runPlaybook(made, "statechart", {
    task: "Audit soundness violation",
    mode: "lean",
    file: "Proofs/Billing.lean",
    theorem: "Billing.balance_nonneg",
  });
  expect(unsound.state).toBe("paused");
  expect(unsound.reason).toContain("Soundness violation");

  // 4. Flag contract: --config is rejected in Lean mode and --tactics is rejected in TLA+ mode.
  const badLeanFlag = await made.asOwner("workflow.start", {
    file: join(import.meta.dir, "../src/workflows/statechart.ts"),
    args: { ...made.fixture, task: "Bad config flag", mode: "lean", file: "A.lean", theorem: "t", config: "A.cfg" },
    wait: true,
    timeoutMs: 30_000,
  }) as { state: string; reason?: string };
  expect(badLeanFlag.state).toBe("paused");
  expect(badLeanFlag.reason).toContain("--config applies only to TLA+ specs");

  const badTlaFlag = await made.asOwner("workflow.start", {
    file: join(import.meta.dir, "../src/workflows/statechart.ts"),
    args: { ...made.fixture, task: "Bad tactics flag", mode: "tla", tactics: true },
    wait: true,
    timeoutMs: 30_000,
  }) as { state: string; reason?: string };
  expect(badTlaFlag.state).toBe("paused");
  expect(badTlaFlag.reason).toContain("--tactics applies only to Lean 4 proofs");
}, 90_000);

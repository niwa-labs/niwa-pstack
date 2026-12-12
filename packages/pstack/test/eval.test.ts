import { expect, test } from "bun:test";
import { join } from "node:path";

import { ROLES, defaultAnswers, pstackHost } from "./support.ts";

test("Eval with no common out-of-vendor judge withholds every grade and recommendation", async () => {
  const made = await pstackHost({
    benny: false, onlyBuiltins: ["eval"],
    roles: { ...ROLES, verifier: { harness: "verifier", vendor: "reviewer" }, judge: { harness: "judge", vendor: "judge" } },
  });
  try {
    made.harnesses.answers = defaultAnswers(made);
    const ran = await made.host.call("workflow.start" as never, {
      file: join(import.meta.dir, "../src/workflows/eval.ts"),
      args: { ...made.fixture, task: "Compare two replies", variants: { independent: "reviewer", ungraded: "judge" } },
      wait: true,
      timeoutMs: 30_000,
    } as never) as { outcome?: unknown };
    expect(ran.outcome).toMatchObject({
      status: "done",
      result: { status: "judged", decision: "incomplete", table: { independent: { readme: null }, ungraded: { readme: null } }, grades: [], recommend: null },
    });
    expect(made.harnesses.calls.some(({ prompt }) => prompt.startsWith("Grade all labeled outputs"))).toBe(false);
  } finally {
    await made.close();
  }
}, 60_000);

test("Eval supports deterministic checks without subjective judge, ITT counts, verbosity stats, and ref-paired variants", async () => {
  const made = await pstackHost({ benny: false, onlyBuiltins: ["eval"] });
  try {
    const base = defaultAnswers(made);
    made.harnesses.answers = {
      ...base,
      "eval:frame": () => ({
        success: "README exists and check passes",
        preregistration: { promoteThreshold: 0.2, exclusionRule: "Exclude runs with missing files" },
        checks: [{ id: "has-readme", cmd: ["test", "-f", "README.md"], description: "README exists" }],
        rubric: [],
        cases: [
          { id: "primary", prompt: "Summarize the billing service.", kind: "primary" },
          { id: "neg-ctrl", prompt: "List the files in this directory.", kind: "negative-control" },
        ],
      }),
      "": ({ prompt }) => ({ answer: prompt.includes("Summarize") ? "Billing service overview." : "README.md" }),
      "eval:synthesis": () => ({ recommendation: null, action: "reject", rationale: "Both arms pass deterministic checks equally." }),
    };
    const ran = await made.host.call("workflow.start" as never, {
      file: join(import.meta.dir, "../src/workflows/eval.ts"),
      args: {
        ...made.fixture,
        task: "Check deterministic behavior across control and treatment",
        variants: {
          control: { harness: "lead", ref: "main" },
          treatment: { harness: "reviewer", ref: "main" },
        },
        control: "control",
        trials: 2,
        includeBlindedPairs: true,
      },
      wait: true,
      timeoutMs: 60_000,
    } as never) as { outcome?: { status: string; result?: any } };

    expect(ran.outcome?.status).toBe("done");
    const result = ran.outcome?.result;
    expect(result.trials).toBe(2);
    expect(result.grades).toEqual([]);
    expect(made.harnesses.calls.some(({ prompt }) => prompt.startsWith("Grade all labeled outputs"))).toBe(false);
    expect(result.table).toEqual({
      control: { primary: 1, "neg-ctrl": 1 },
      treatment: { primary: 1, "neg-ctrl": 1 },
    });
    expect(result.spread.control.primary).toMatchObject({ mean: 1, spread: 0, trials: 2, passK: 1 });
    expect(result.itt).toMatchObject({ assigned: 8, completed: 8, adherent: 8, contaminated: 0, dropouts: 0 });
    expect(result.verbosity.control.meanChars).toBeGreaterThan(0);
    expect(result.blindedPairs).toHaveLength(4);
    expect(result.action).toBe("reject");
  } finally {
    await made.close();
  }
}, 60_000);

test("Eval runs counterbalanced pairwise A/B swap passes and turns order flips into ties", async () => {
  const made = await pstackHost({ benny: false, onlyBuiltins: ["eval"] });
  try {
    const base = defaultAnswers(made);
    let judgePass = 0;
    made.harnesses.answers = {
      ...base,
      "": ({ prompt }) => {
        if (!prompt.startsWith("Grade all labeled outputs")) return { answer: "Billing service answer." };
        judgePass += 1;
        const rows = JSON.parse(prompt.split("\n\n").at(-1)!) as Array<{ label: string }>;
        // Position-biased judge always gives the first presented row 1.0 and the second 0.4.
        return {
          grades: rows.map(({ label }, idx) => ({
            label,
            scores: idx === 0 ? { right: 1, short: 1, plain: 1 } : { right: 0.4, short: 0.4, plain: 0.4 },
            rationale: `Pass ${String(judgePass)} rank ${String(idx + 1)}`,
          })),
        };
      },
      "eval:synthesis": () => ({ recommendation: null, action: "inconclusive", rationale: "Order flip canceled apparent win." }),
    };
    const ran = await made.host.call("workflow.start" as never, {
      file: join(import.meta.dir, "../src/workflows/eval.ts"),
      args: {
        ...made.fixture,
        task: "Compare two variants with pairwise swap",
        variants: { a: "lead", b: "reviewer" },
        pairwiseSwap: true,
      },
      wait: true,
      timeoutMs: 60_000,
    } as never) as { outcome?: { status: string; result?: any } };

    expect(ran.outcome?.status).toBe("done");
    expect(judgePass).toBe(2);
    expect(ran.outcome?.result.pairwise).toHaveLength(1);
    expect(ran.outcome?.result.pairwise[0].flipped).toBe(true);
    expect(ran.outcome?.result.decision).toBe("tie");
    expect(ran.outcome?.result.recommend).toBeNull();
  } finally {
    await made.close();
  }
}, 60_000);

test("Eval flags transcript contamination (git history reads) in ITT totals and withholds recommendation", async () => {
  const made = await pstackHost({
    benny: false,
    onlyBuiltins: ["eval"],
    transcriptRecords: (session) =>
      session.harness === "reviewer"
        ? [{ kind: "tool-call", callId: "c1", name: "shell", category: "shell", input: { command: "git log -n 5" } }]
        : [],
  });
  try {
    const base = defaultAnswers(made);
    made.harnesses.answers = {
      ...base,
      "": ({ prompt }) => {
        if (!prompt.startsWith("Grade all labeled outputs")) return { answer: "Billing service answer." };
        const rows = JSON.parse(prompt.split("\n\n").at(-1)!) as Array<{ label: string }>;
        return {
          grades: rows.map(({ label }, idx) => ({
            label,
            scores: idx === 0 ? { right: 1, short: 1, plain: 1 } : { right: 0.5, short: 0.5, plain: 0.5 },
            rationale: "Graded",
          })),
        };
      },
      "eval:synthesis": () => ({ recommendation: "treatment", action: "inconclusive", rationale: "Contamination detected." }),
    };
    const ran = await made.host.call("workflow.start" as never, {
      file: join(import.meta.dir, "../src/workflows/eval.ts"),
      args: {
        ...made.fixture,
        task: "Check contamination audit",
        variants: { control: "lead", treatment: "reviewer" },
        control: "control",
      },
      wait: true,
      timeoutMs: 60_000,
    } as never) as { outcome?: { status: string; result?: any } };

    expect(ran.outcome?.status).toBe("done");
    const result = ran.outcome?.result;
    expect(result.itt).toMatchObject({ assigned: 2, completed: 2, adherent: 1, contaminated: 1, dropouts: 0 });
    expect(result.decision).toBe("inconclusive");
    expect(result.recommend).toBeNull();
    const contaminatedCell = result.cells.find((c: { variant: string }) => c.variant === "treatment");
    expect(contaminatedCell.contamination[0]).toContain("git-history");
  } finally {
    await made.close();
  }
}, 60_000);

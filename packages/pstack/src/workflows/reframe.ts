// Reframe: teach the operator the expert words for what they are building, starting from their own files, code and
// description. When a vague description could name more than one problem, list the candidate problems with the signs
// that tell them apart, pick the likeliest, rank 8-12 expert terms with checked citations, borrow from 2-3 neighboring
// fields, note blind spots, and rewrite the description with the new vocabulary.

import type { ScriptApi } from "@niwa-labs/niwa/script";

import { playbookInput, reframeFieldsSchema } from "./lib/inputs.ts";
import { roles, seatOptions, stepTag, withTask } from "./lib/script.ts";
import { brief } from "./lib/texts.ts";
import text from "./texts/reframe.json";

declare const workflow: ScriptApi["workflow"];
declare const z: ScriptApi["z"];

const candidateProblem = z.strictObject({
  term: z.string().trim().min(1).max(160),
  problem: z.string().trim().min(1).max(600),
  distinguishingSign: z.string().trim().min(1).max(600),
});

const disambiguationSchema = z.strictObject({
  ambiguous: z.boolean(),
  candidateProblems: z.array(candidateProblem).min(2).max(3).optional(),
  picked: z.strictObject({
    term: z.string().trim().min(1).max(160),
    why: z.string().trim().min(1).max(1000),
  }),
}).superRefine((value, ctx) => {
  if (value.ambiguous && (!value.candidateProblems || value.candidateProblems.length < 2)) {
    ctx.addIssue({ code: "custom", path: ["candidateProblems"], message: "List 2 or 3 candidate problems when the description is ambiguous" });
  }
});

const termEntry = z.strictObject({
  term: z.string().trim().min(1).max(160),
  meaning: z.string().trim().min(1).max(400),
  mapsTo: z.string().trim().min(1).max(400),
  citation: z.strictObject({
    name: z.string().trim().min(1).max(200),
    url: z.string().url().max(500),
    verified: z.literal(true),
  }),
  unlocksPrompt: z.string().trim().min(1).max(600),
});

const neighborField = z.strictObject({
  field: z.string().trim().min(1).max(160),
  carriesOver: z.string().trim().min(1).max(600),
  breaksAt: z.string().trim().min(1).max(600),
  borrowedTerms: z.array(z.string().trim().min(1).max(120)).min(1).max(8),
});

const nextPlaybook = z.enum([
  "investigation",
  "feature",
  "bug-fix",
  "refactoring",
  "prototype",
  "multi-phase-plan",
  "perf-issue",
  "statechart",
]);

const vocabularySchema = z.strictObject({
  terms: z.array(termEntry).min(8).max(12),
  neighboringFields: z.array(neighborField).min(2).max(3),
  blindSpots: z.array(z.string().trim().min(1).max(400)).min(1).max(10),
  rewrittenDescription: z.string().trim().min(1).max(4000),
  recommendedPlaybook: nextPlaybook.optional(),
});

export default workflow(
  {
    name: "pstack-reframe",
    description: "Name expert terms and rewrite a vague description",
    input: playbookInput().extend(reframeFieldsSchema().shape),
    output: z.strictObject({
      status: z.literal("reframed"),
      ambiguous: z.boolean(),
      candidateProblems: z.array(candidateProblem).optional(),
      picked: z.strictObject({ term: z.string(), why: z.string() }),
      terms: z.array(termEntry),
      neighboringFields: z.array(neighborField),
      blindSpots: z.array(z.string()),
      rewrittenDescription: z.string(),
      next: z.strictObject({
        playbook: nextPlaybook,
        request: z.string(),
      }).optional(),
    }),
    uses: ["pstack.seat", "session.start.*"],
    phases: [
      { title: "Disambiguate", detail: "Identify candidate problems if the description is vague" },
      { title: "Reframe", detail: "Rank expert terms, borrow from neighboring fields, and rewrite" },
    ],
  },
  async ({ task, repo, files, complexity, risk, budget }, niwa) => withTask(niwa, "reframe", { complexity, risk, budget }, async () => {
    const seats = await roles();
    const fileNote = files && files.length > 0
      ? `Start by reading these repository files before framing: ${files.join(", ")}.`
      : "Start from the operator's own files, code, and description in the repository, not a summary.";

    niwa.phase("Disambiguate");
    const disambiguated = await niwa.ask(
      { ...seatOptions(seats.lead), mode: "ask", cwd: repo.local, schema: disambiguationSchema, key: "disambiguate" },
      brief(stepTag("reframe", "disambiguate"), text, task, [
        "Work read-only. Do not edit any file.",
        fileNote,
        "Determine whether the description could name more than one distinct problem. If so, set ambiguous: true, list the 2 or 3 problems it could be with the one term that names each and the concrete sign that tells it apart, and pick the most likely one with why.",
        "If the description unambiguously names one problem, set ambiguous: false and record the concrete problem term and why.",
      ]),
    );

    niwa.phase("Reframe");
    const framed = await niwa.ask(
      { ...seatOptions(seats.lead), mode: "ask", cwd: repo.local, schema: vocabularySchema, key: "vocabulary" },
      brief(stepTag("reframe", "vocabulary"), text, task, [
        "Work read-only. Do not edit any file.",
        fileNote,
        `Selected problem framing: ${JSON.stringify(disambiguated)}`,
        "Return 8 to 12 expert terms ranked by how much each would change what gets built. Confirm every citation URL uses the term that way (verified: true); drop any citation you cannot confirm.",
        "Return 2 or 3 neighboring fields with what carries over, where the analogy breaks, and which terms come back. List blind spots they did not mention, then rewrite their description with the new words. No padding.",
      ]),
    );

    return {
      status: "reframed" as const,
      ambiguous: disambiguated.ambiguous,
      ...(disambiguated.candidateProblems === undefined ? {} : { candidateProblems: disambiguated.candidateProblems }),
      picked: disambiguated.picked,
      terms: framed.terms,
      neighboringFields: framed.neighboringFields,
      blindSpots: framed.blindSpots,
      rewrittenDescription: framed.rewrittenDescription,
      ...(framed.recommendedPlaybook === undefined
        ? {}
        : { next: { playbook: framed.recommendedPlaybook, request: framed.rewrittenDescription } }),
    };
  }),
);

/**
 * The action references of the upstream sync: what its script calls on the pstack plugin.
 */

import { actionRef } from "@niwa-labs/niwa/core";
import { z } from "zod";

/** The upstream sync's own steps, done by the plugin in a worktree: the tool and git run on the host, not in a box. */
const UpstreamPlace = {
  place: z.string().min(1).describe("Target Niwa worktree path"),
  package: z.string().min(1).default("packages/pstack").describe('Relative package folder in worktree (default "packages/pstack")'),
};
const UpstreamCheckout = {
  checkout: z.string().min(1).describe("Read-only path to local upstream Git checkout"),
};

/** The numbers the map tool prints for a measurement. */
export const UpstreamSummary = z.strictObject({
  problems: z.number(),
  textProblems: z.number(),
  coverage: z.number(),
  entries: z.number(),
  unchanged: z.number(),
  touched: z.number(),
  gone: z.number(),
  uncovered: z.number(),
  error: z.string().optional(),
});
export type UpstreamSummary = z.infer<typeof UpstreamSummary>;

export const pstackUpstreamRefresh = actionRef("pstack.upstream.refresh", {
  description: "Snapshot an upstream Git checkout at a commit (default HEAD) into a Niwa worktree package directory.",
  input: z.strictObject({
    ...UpstreamPlace,
    ...UpstreamCheckout,
    commit: z.string().min(1).optional().describe("Upstream commit ref or SHA (defaults to HEAD)"),
  }),
  output: z.strictObject({ commit: z.string() }),
});

export const pstackUpstreamMeasure = actionRef("pstack.upstream.measure", {
  description: "Measure upstream map coverage and text drift in a worktree, writing full diagnostics to .upstream-map-report.json.",
  input: z.strictObject({ ...UpstreamPlace, ...UpstreamCheckout }),
  output: UpstreamSummary,
});

export const pstackUpstreamRecord = actionRef("pstack.upstream.record", {
  description: "Update upstream map ranges in a worktree for unchanged entries and explicitly accepted entry ids.",
  input: z.strictObject({
    ...UpstreamPlace,
    ...UpstreamCheckout,
    accept: z.array(z.string().min(1)).max(1000).default([]).describe("Changed upstream map entry ids to accept (default [])"),
  }),
  output: z.strictObject({ recorded: z.number(), refused: z.string().optional() }),
});

export const pstackUpstreamAssemble = actionRef("pstack.upstream.assemble", {
  description: "Assemble mapped upstream prompt texts into a worktree's package directory.",
  input: z.strictObject({ ...UpstreamPlace, ...UpstreamCheckout }),
  output: z.strictObject({ texts: z.number() }),
});

export const pstackUpstreamCommit = actionRef("pstack.upstream.commit", {
  description: "Stage and commit changes under relative worktree paths when modified, returning head SHA.",
  input: z.strictObject({
    place: z.string().min(1).describe("Target Niwa worktree path"),
    message: z.string().min(1).max(500).describe("Git commit message"),
    paths: z.array(z.string().min(1)).min(1).max(50).describe("Relative paths inside worktree to stage"),
  }),
  output: z.strictObject({ head: z.string(), committed: z.boolean() }),
});

export const pstackUpstreamState = actionRef("pstack.upstream.state", {
  description: "Read a worktree's head SHA and changed relative paths since base (default limit 20; pass cursor for more).",
  input: z.strictObject({
    place: z.string().min(1).describe("Target Niwa worktree path"),
    base: z.string().min(1).optional().describe("Base Git ref or SHA to diff against"),
    paths: z.array(z.string().min(1)).max(50).default([]).describe("Restrict diff to relative path prefixes (default [])"),
    prefix: z.string().min(1).optional().describe("Filter changed paths by prefix"),
    limit: z.number().int().min(1).max(200).optional().describe("Max changed paths per page (default 20, max 200)"),
    cursor: z.string().min(1).max(2048).optional().describe("Pagination cursor from previous nextCursor"),
  }),
  output: z.strictObject({
    head: z.string(),
    changed: z.array(z.string()),
    totalChanged: z.number().int().nonnegative(),
    nextCursor: z.string().min(1).optional(),
    hasMore: z.literal(true).optional(),
  }),
});

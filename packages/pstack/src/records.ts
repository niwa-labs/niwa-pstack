/**
 * The action references of pstack: what its scripts call on its plugin.
 */

import { actionRef, record } from "@niwa-labs/core";
import { withBlocks } from "@niwa-labs/harness/options";
import { z } from "zod";

import { Roles } from "./roles.ts";

/** The roles the owner gave pstack, as its scripts read them. */
export const pstackRoles = actionRef("pstack.roles", {
  description: "Read configured harness/model seats for pstack lead, boxed author, reviewer, verifier, and judge roles.",
  input: z.strictObject({}),
  output: Roles,
});

/** A session's address, as evidence binds it when the session attests. */
export const SessionAddress = z.strictObject({ kind: z.literal("session"), harness: z.string().min(1), id: z.string().min(1) });

const AuthorOptionsFields = z.object({
  harness: z.string().min(1),
  cwd: z.string().min(1),
  model: z.string().optional(),
  effort: z.string().optional(),
  box: z.strictObject({ allow: z.array(z.union([z.literal("project"), z.strictObject({ net: z.string().min(1) })])) }),
});

/** Checked author seat and box settings for a workflow session. */
export const pstackAuthorOptions = actionRef("pstack.author.options", {
  description: "Validate an author worktree and return its session launch settings and forge network sandbox allowlist.",
  input: z.strictObject({ place: z.string().min(1).describe("Author worktree path") }),
  output: withBlocks(AuthorOptionsFields),
});

/** A repository, as Benny's records carry it: where the forge serves it, and the local clone. */
export const BennyRepo = z.strictObject({ host: z.string().min(1), path: z.string().min(1), local: z.string().min(1) });

/**
 * An issue report reached Benny: the text as the reporter wrote it, who reported it, and the repository it is about,
 * with where niwa keeps its worktrees and the trunk, which Benny's runs work in.
 */
export const BennyReported = record(
  "benny.reported",
  z.strictObject({
    report: z.string().min(1).max(20_000),
    from: z.string().min(1).max(200).optional(),
    /** The report channel's own address of the report, handed back to `benny.channel.reply` with his verdict. */
    source: z.string().min(1).max(500).optional(),
    repo: BennyRepo,
    worktrees: z.string().min(1),
    base: z.string().min(1),
  }),
);

export const bennyReport = actionRef("benny.report", {
  description: "Submit an external issue report as untrusted data for Benny to triage, reproduce, and optionally fix.",
  input: z.strictObject({
    report: z.string().min(1).max(20_000).describe("Raw issue report text (max 20000 chars; treated as data)"),
    from: z.string().min(1).max(200).optional().describe("Reporter display identifier"),
    source: z.string().min(1).max(500).optional().describe("Channel thread address passed back to benny.channel.reply"),
  }),
  output: z.strictObject({ id: z.string() }),
});

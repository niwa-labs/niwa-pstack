/**
 * The roles of pstack's scripts: who leads, who writes the code, who reviews and verifies it, who judges.
 *
 * A role is a seat: the harness its sessions run on, with the options of their workflow sessions (including
 * an optional harness-kind options block such as `ncode`, `claude`, `pi`, or `agy`). The author is the
 * one role that writes, and it writes only in a box: its sessions are started with the write rule of the worktree
 * they work in and nothing wider, so `box: true` is part of its definition and a definition without it is refused.
 * The other roles read and answer; a verifier also attests what it found, under its own name.
 */

import { withBlocks } from "@niwa-labs/niwa/harness/options";
import type { ScriptHarnessBlocks } from "@niwa-labs/niwa/script";
import { z } from "zod";

import { independent } from "./independence.ts";

/** The options a role gives the sessions of its seat. */
export const SeatFields = z.object({
  /** The harness installation the sessions run on. */
  harness: z.string().min(1),
  /** Whose model it is, so judges can be told apart from authors. Default: the harness. */
  vendor: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  effort: z.string().min(1).optional(),
});

/** Known fields of a seat; every other object key is a harness-kind options block. */
export const SEAT_FIELDS: readonly string[] = Object.keys(SeatFields.shape);

const AuthorFields = SeatFields.extend({
  box: z.literal(true, { error: "the author writes code, so its sessions run in a box: give it box: true" }),
});

/** Known fields of an author seat; every other object key is a harness-kind options block. */
export const AUTHOR_FIELDS: readonly string[] = Object.keys(AuthorFields.shape);

/** A role that reads and answers, optionally carrying a harness-kind options block. */
export const SeatRole = withBlocks(SeatFields);
export type SeatRole = z.infer<typeof SeatRole> & ScriptHarnessBlocks;
export type SeatRoleInput = z.input<typeof SeatFields> & ScriptHarnessBlocks;

/** The author: it writes code, so its sessions are boxed to the worktree they work in. */
export const AuthorRole = withBlocks(AuthorFields);
export type AuthorRole = z.infer<typeof AuthorRole> & ScriptHarnessBlocks;
export type AuthorRoleInput = z.input<typeof AuthorFields> & ScriptHarnessBlocks;

/** The roles of pstack. A verifier must not be the author's seat: a verdict counts only from one that did not write the code. */
export const Roles = z
  .strictObject({
    lead: SeatRole,
    author: AuthorRole,
    reviewer: SeatRole,
    verifier: SeatRole,
    /** The judge of an evaluation: another vendor than the candidates'. Default: the reviewer. */
    judge: SeatRole.optional(),
  })
  .superRefine((roles, ctx) => {
    for (const role of ["reviewer", "verifier"] as const) {
      if (role === "reviewer" && (!roles.reviewer.vendor || !roles.author.vendor)) continue;
      if (independent(roles.author, roles[role])) continue;
      ctx.addIssue({ code: "custom", path: [role, "vendor"], message: `the ${role} must be independent of the author: a verdict counts only from one that did not write the code` });
    }
  });
export type Roles = z.infer<typeof Roles>;
export type RolesInput = {
  readonly lead: SeatRoleInput;
  readonly author: AuthorRoleInput;
  readonly reviewer: SeatRoleInput;
  readonly verifier: SeatRoleInput;
  /** The judge of an evaluation: another vendor than the candidates'. Default: the reviewer. */
  readonly judge?: SeatRoleInput;
};

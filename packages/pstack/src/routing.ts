import { action, actionRef, record, recordId } from "@niwa-labs/niwa/core";
import type { Caller } from "@niwa-labs/niwa/core";
import type { WorktreeCleanupPolicy } from "@niwa-labs/niwa/flow-code";
import { withBlocks } from "@niwa-labs/niwa/harness/options";
import { harnessList } from "@niwa-labs/niwa/sessions/records";
import type { PluginApi } from "@niwa-labs/niwa/plugin";
import { z } from "zod";

import { independent } from "./independence.ts";
import { AuthorRole, SeatFields, SeatRole } from "./roles.ts";
import type { Roles, SeatRoleInput } from "./roles.ts";
import { BUDGET, CLEANUP_POLICIES, COMPLEXITY, RISK } from "./task-profile.ts";

export const CleanupPolicy = z.enum(CLEANUP_POLICIES);

// Structural view of SessionProfiles. Plugin imports are limited to /records.
// Sessions owns profile validation, options and expansion at session.start.
export type PstackProfiles = Readonly<Record<string, {
  readonly harness: string;
  readonly vendor?: string;
  readonly description: string;
  readonly box?: unknown;
}>>;

const Task = z.strictObject({
  complexity: z.enum(COMPLEXITY).default("standard"),
  risk: z.enum(RISK).default("medium"),
  budget: z.enum(BUDGET).default("medium"),
});
const Attempt = Task.extend({ playbook: z.string().min(1), attempt: z.number().int().positive() });
type Attempt = z.output<typeof Attempt>;

export interface PstackRouteContext extends Attempt {
  readonly role: keyof Roles;
  readonly authorVendor: string | undefined;
}

export interface Routing<P extends PstackProfiles> {
  readonly profiles?: P;
  readonly route?: (ctx: PstackRouteContext) => NoInfer<keyof P & string> | SeatRoleInput;
}

const Assigned = SeatFields.extend({ profile: z.string().min(1).optional() });
const Seat = withBlocks(Assigned);
const Assignment = z.strictObject({
  lead: Seat, author: withBlocks(Assigned.extend({ box: z.literal(true) })),
  reviewer: Seat, verifier: Seat, judge: Seat.optional(),
});
const Receipt = record("pstack.seat", z.strictObject({
  scope: z.string(), context: Attempt, seats: Assignment, cleanup: CleanupPolicy.optional(),
}), { providerOnly: "pstack" });

/** No seat is reserved when a caller checks eligibility for an attempt. */
export const pstackPreflight = actionRef("pstack.preflight", {
  description: "Check availability and isolation of the routed roles without starting a playbook",
  input: Task.extend({
    playbook: z.enum(["investigation", "feature", "bug-fix", "refactoring"]),
    independent: z.boolean().default(false),
    forge: z.string().min(1).optional(),
  }),
  output: z.union([
    z.strictObject({ available: z.literal(true) }),
    z.strictObject({ available: z.literal(false), reason: z.string().min(1) }),
  ]),
  internal: true,
});

export const pstackSeat = actionRef("pstack.seat", {
  description: "Pin the playbook's seats together for one logical attempt of the calling run.",
  input: Attempt,
  output: Assignment.extend({ seatId: z.string().min(1), cleanup: CleanupPolicy.optional() }),
});

export function resolveSeats(roles: Roles, options: Routing<PstackProfiles>, context: Attempt) {
  function pick(role: keyof Roles, authorVendor?: string) {
    const choice = options.route?.({ ...context, role, authorVendor });
    if (choice === undefined) return roles[role];
    if (typeof choice !== "string") {
      return role === "author" && "box" in choice ? AuthorRole.parse(choice) : SeatRole.parse(choice);
    }
    const profile = options.profiles && Object.hasOwn(options.profiles, choice) ? options.profiles[choice] : undefined;
    if (!profile) throw new Error(`Unknown pstack session profile "${choice}"`);
    // session.start applies profile.box last, which could replace the checked worktree box.
    if (profile.box !== undefined) throw new Error(`pstack profile "${choice}" cannot override the workflow box`);
    return { harness: profile.harness, profile: choice, ...(profile.vendor ? { vendor: profile.vendor } : {}) };
  }
  const author = pick("author")!;
  const judge = pick("judge", author.vendor);
  const seats = Assignment.parse({
    author: { ...author, box: true },
    lead: pick("lead", author.vendor),
    reviewer: pick("reviewer", author.vendor),
    verifier: pick("verifier", author.vendor),
    ...(judge ? { judge } : {}),
  });
  for (const role of ["reviewer", "verifier"] as const) {
    if (role === "reviewer" && !options.route && (!author.vendor || !seats.reviewer.vendor)) continue;
    if (!independent(author, seats[role])) throw new Error(`The ${role} must be independent of the author vendor`);
  }
  if (context.risk === "high" && (!author.vendor || !seats.verifier.vendor)) {
    throw new Error("High risk requires explicit author and independent verifier vendors");
  }
  return seats;
}

function scopeOf(caller: Caller) {
  if (caller.kind === "client") return caller.principal ? JSON.stringify([caller.principal.kind, caller.principal.id]) : "client:" + caller.id;
  return caller.kind === "host" ? "host" : "handler:" + caller.handler;
}

export function registerSeats(
  api: PluginApi,
  roles: Roles,
  options: Routing<PstackProfiles>,
  defaultCleanup: WorktreeCleanupPolicy = "on-land",
  forges: readonly string[] = [],
) {
  api.declare(Receipt);
  api.action(action(pstackPreflight, {
    effect: "read", recovery: "repeat",
    async run({ independent: requireReview, forge, ...context }, ctx) {
      let seats: z.output<typeof Assignment>;
      try {
        seats = resolveSeats(roles, options, { ...context, attempt: 1 });
      } catch (error) {
        return { available: false as const, reason: error instanceof Error && error.message.trim() ? error.message : "P-Stack role routing unavailable" };
      }
      const investigation = context.playbook === "investigation";
      if (!investigation && (!forge || !forges.includes(forge) || !api.actionMeta("forge.pr.ensure")))
        return { available: false as const, reason: "P-Stack needs an authorized forge for PR delivery" };
      if (requireReview && (investigation || !independent(seats.author, seats.reviewer) || !independent(seats.author, seats.verifier)))
        return { available: false as const, reason: "Independent review unavailable for this playbook" };
      const required = investigation ? [seats.lead] : [seats.lead, seats.author, seats.reviewer, seats.verifier];
      for (const name of new Set(required.map(seat => seat.harness))) {
        const { items } = await ctx.step(harnessList, { name, limit: 100 });
        if (!items.some(h => h.name === name))
          return { available: false as const, reason: "P-Stack role harness unavailable: " + name };
      }
      return { available: true as const };
    },
  }));
  api.action(action(pstackSeat, {
    recovery: "repeat", effect: "record", world: "niwa",
    async run(context, ctx) {
      const journal = api.journal?.();
      if (!journal) throw new Error("pstack needs its journal for seat assignments");
      const scope = scopeOf(ctx.caller);
      for (const row of journal.find({ type: Receipt.name, field: "scope", equals: scope })) {
        const saved = Receipt.schema.parse(row.data);
        if (saved.context.playbook === context.playbook && saved.context.attempt === context.attempt) {
          if (JSON.stringify(saved.context) !== JSON.stringify(context)) throw new Error("Task profile changed within a pinned attempt");
          return { ...saved.seats, seatId: row.id, cleanup: saved.cleanup ?? defaultCleanup };
        }
      }
      const seats = resolveSeats(roles, options, context);
      const row = await ctx.emit(Receipt, { scope, context, seats, cleanup: defaultCleanup });
      return { ...seats, seatId: row.id, cleanup: defaultCleanup };
    },
  }));
  return (seatId: string, caller: Caller) => {
    const row = api.journal?.()?.get(recordId(seatId));
    const saved = row?.type === Receipt.name ? Receipt.schema.parse(row.data) : undefined;
    if (!saved || saved.scope !== scopeOf(caller)) throw new Error("Unknown seat assignment for this caller");
    return saved.seats.author;
  };
}

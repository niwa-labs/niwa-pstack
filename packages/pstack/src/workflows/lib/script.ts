/**
 * The client of the script a helper runs in, bound via `withClient(niwa, ...)` or read from `globalThis` when a unit
 * test calls a helper directly: the helpers import nothing of the script runtime, only its types, so a stored copy of
 * a script finds them as the script itself does.
 */

import { AsyncLocalStorage } from "node:async_hooks";

import type { ScriptApi, ScriptClient, ScriptHarnessBlocks, ScriptSession, SessionOptions } from "@niwa-labs/script";

const CLIENT = new AsyncLocalStorage<ScriptClient>();

/** Run a workflow handler with its explicit `niwa` client bound for shared pstack helpers. */
export function withClient<T>(niwa: ScriptClient | undefined, fn: () => T): T {
  return niwa === undefined ? fn() : CLIENT.run(niwa, fn);
}

/** The active `niwa` client of the script that calls a helper. */
export function api(): ScriptClient {
  const bound = CLIENT.getStore();
  if (bound !== undefined) return bound;
  const globals = globalThis as unknown as Partial<ScriptApi> & { niwa?: ScriptClient };
  if (globals.niwa !== undefined) return globals.niwa;
  const sessionFn = globals.session;
  const sessionsObj = globals.sessions;
  if (typeof globals.call !== "function" || typeof globals.ask !== "function" || (typeof sessionsObj?.open !== "function" && typeof sessionFn !== "function")) {
    throw new Error("pstack's helpers run inside a workflow script: niwa client must be available");
  }
  const sessions: ScriptClient["sessions"] = sessionsObj ?? {
    open: async (options) => await sessionFn!(options),
  };
  return {
    ...(globals as Record<string, unknown>),
    sessions,
  } as unknown as ScriptClient;
}

/** A repository as pstack's scripts are given it: where the forge serves it, and the local clone. */
export interface Repo {
  /** The host of the forge: `gitlab.example.com`. */
  host: string;
  /** The path of the project on it: `acme/billing`. */
  path: string;
  /** The real path of the local clone. */
  local: string;
}

/** The repository as forge's actions name it. */
export const forgeRepo = (repo: Repo): { host: string; path: string } => ({ host: repo.host, path: repo.path });

/** The subject of a pull request, as evidence names it: `gitlab.example.com/acme/billing/pr/7`. */
export const prSubject = (repo: Repo | { host: string; path: string }, number: number): string => `${repo.host}/${repo.path}/pr/${String(number)}`;

/** An address, as evidence binds a session that attests. */
export type SessionAddress = ScriptSession["address"];

/** A seat of a role, as the options of a workflow session. */
export interface Seat extends ScriptHarnessBlocks {
  harness: string;
  vendor?: string;
  model?: string;
  effort?: string;
}

const SEAT_FIELDS = new Set(["harness", "vendor", "model", "effort", "box"]);

function seatBlocksOf(seat: Seat): Record<string, Readonly<Record<string, unknown>>> {
  const blocks: Record<string, Readonly<Record<string, unknown>>> = {};
  for (const [key, value] of Object.entries(seat)) {
    if (SEAT_FIELDS.has(key) || value === undefined) continue;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      blocks[key] = value as Readonly<Record<string, unknown>>;
    }
  }
  return blocks;
}

/** The roles, as `pstack.roles` answers them. */
export interface Roles {
  lead: Seat;
  author: Seat & { box: true };
  reviewer: Seat;
  verifier: Seat;
  judge?: Seat;
}

/** The roles the owner gave pstack. */
export async function roles(): Promise<Roles> {
  return (await api().call("pstack.roles", {}, { key: "roles" })) as Roles;
}

/** The launch options for a seat. */
export function seatOptions(seat: Seat): Pick<SessionOptions, "harness" | "model" | "effort"> & ScriptHarnessBlocks {
  return {
    ...seatBlocksOf(seat),
    harness: seat.harness,
    ...(seat.model === undefined ? {} : { model: seat.model }),
    ...(seat.effort === undefined ? {} : { effort: seat.effort }),
  };
}

/** Niwa tools for lending a bounded question to a child session of the current run. */
export const HELPER_ACTIONS = ["harness.list", "session.start", "session.ask", "session.end"];

/** The checked session settings for the author seat in a worktree. */
export async function authorOptions(key: string, place: string, helpers = false): Promise<SessionOptions> {
  const settings = (await api().call("pstack.author.options", { place }, { key: `${key}-options` })) as SessionOptions & { harness: string };
  if (!helpers) return settings;
  const visible = HELPER_ACTIONS.map((action) => action === "session.start" ? `session.start@${settings.harness}` : action);
  return { ...settings, visible };
}

/** The tag a prompt opens with: which step of which playbook it is, so a transcript shows where it came from. */
export const stepTag = (playbook: string, step: string): string => `[pstack:${playbook}:${step}]`;

/**
 * Browser-safe data loading and normalization helpers for Pstack Studio screens.
 * Uses only `NiwaClient` and standard Web APIs (zero Node or server imports).
 */

import type { NiwaClient, ViewerSummary } from "@niwa-labs/niwa/ui";
import type { WorkState } from "@niwa-labs/niwa/ui-kit";

export type Dict = Record<string, any>;

export interface PstackWorkflowEntry {
  readonly id: string;
  readonly version: string;
  readonly name: string;
  readonly description?: string;
  readonly broken?: boolean;
}

export interface EntryWorkflowSchema {
  readonly id: string;
  readonly version: string;
  readonly schema: Dict;
}

export interface StudioRunPhase {
  readonly title: string;
  readonly state: string;
  readonly detail?: string;
  readonly stepKeys?: readonly string[];
}

export interface StudioRunRow {
  readonly run: string;
  readonly name?: string;
  readonly label?: string;
  readonly state: string;
  readonly workflow?: string;
  readonly directory?: string;
  readonly requestedAt?: string;
  readonly updatedAt?: string;
  readonly about?: string;
  readonly waiting?: string;
  readonly requests?: number;
  readonly phases?: readonly StudioRunPhase[];
}

export interface StudioDecision {
  readonly row: Dict;
  readonly run: string;
  readonly signature: string;
}

export interface StudioBennyReport {
  readonly id: string;
  readonly at: number;
  readonly report: string;
  readonly from?: string;
  readonly source?: string;
  readonly repo: { readonly host: string; readonly path: string; readonly local?: string };
  readonly base: string;
  readonly verdict?: string;
  readonly owner?: string;
  readonly summary?: string;
  readonly tracker?: { readonly id: string; readonly url: string };
  readonly triageRun?: StudioRunRow;
  readonly reproduceRun?: StudioRunRow;
}

export interface StudioRoleSeat {
  readonly harness: string;
  readonly vendor?: string;
  readonly model?: string;
  readonly effort?: string;
  readonly box?: boolean;
}

export interface StudioRoles {
  readonly lead: StudioRoleSeat;
  readonly author: StudioRoleSeat;
  readonly reviewer: StudioRoleSeat;
  readonly verifier: StudioRoleSeat;
  readonly judge?: StudioRoleSeat;
}

export interface GitRootItem {
  readonly id: string;
  readonly rev: number;
  readonly name: string;
  readonly remote: { readonly host: string; readonly path: string } | null;
  readonly base: string;
  readonly source: "config" | "action";
}

export interface GitRootCatalog {
  readonly roots: readonly GitRootItem[];
  readonly selected?: GitRootItem;
}

export interface PrBindingData {
  readonly run: string;
  readonly repo: { readonly host: string; readonly path: string };
  readonly number: number;
  readonly head: string;
  readonly author: { readonly kind: "session"; readonly harness: string; readonly id: string };
  readonly worktree: {
    readonly id: string;
    readonly path: string;
    readonly branch: string;
    readonly repo: string;
  };
}

export interface StudioData {
  readonly viewer: ViewerSummary | null;
  readonly workflows: readonly PstackWorkflowEntry[];
  readonly runs: readonly StudioRunRow[];
  readonly active: readonly StudioRunRow[];
  readonly recent: readonly StudioRunRow[];
  readonly entry?: EntryWorkflowSchema;
  readonly decisions: readonly StudioDecision[];
  readonly bennyReports: readonly StudioBennyReport[];
  readonly roles: StudioRoles | null;
  readonly selectedRun?: StudioRunRow;
  readonly inspected?: Dict;
  readonly warnings: readonly string[];
  can(action: string): boolean;
  needsDecision(run: StudioRunRow): boolean;
}

const FINISHED_STATES = new Set([
  "finished",
  "done",
  "completed",
  "cancelled",
  "failed",
  "stopped",
  "superseded",
]);

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err && typeof (err as Dict).message === "string") {
    return (err as Dict).message;
  }
  return String(err);
}

export function cleanText(value: unknown, max = 240, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  const compact = value.replace(/\s+/g, " ").trim();
  if (!compact) return fallback;
  return compact.length <= max ? compact : `${compact.slice(0, max - 1)}…`;
}

export function runTitle(row: Pick<StudioRunRow, "name" | "label" | "run">): string {
  return String(row.name || row.label || row.run).replace(/^\/entry\s*·\s*/, "").trim() || row.run;
}

export function isFinishedState(row: { readonly state?: string } | undefined): boolean {
  return Boolean(row?.state && FINISHED_STATES.has(row.state));
}

export function runWorkState(row: { readonly state?: string; readonly about?: string }, needsOwner = false): WorkState {
  if (needsOwner) return "waiting";
  if (row.about?.startsWith("failed:")) return "failed";
  if (row.about === "cancelled") return "stopped";
  switch (row.state) {
    case "running":
    case "current":
      return "running";
    case "paused":
    case "waiting":
      return "waiting";
    case "finished":
    case "completed":
    case "done":
    case "succeeded":
      return "done";
    case "failed":
      return "failed";
    case "cancelled":
    case "stopped":
    case "superseded":
      return "stopped";
    case "skipped":
      return "skipped";
    default:
      return "pending";
  }
}

export function runStatusLabel(row: { readonly state?: string; readonly about?: string }, needsOwner = false): string {
  if (needsOwner) return "Decision needed";
  if (row.about?.startsWith("failed:")) return "Failed";
  if (row.about === "cancelled") return "Stopped";
  if (row.about?.startsWith("superseded")) return "Superseded";
  switch (row.state) {
    case "running":
      return "Running";
    case "current":
      return "In progress";
    case "paused":
      return "Paused";
    case "waiting":
      return "Waiting";
    case "finished":
    case "completed":
    case "done":
    case "succeeded":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
    case "stopped":
      return "Stopped";
    case "superseded":
      return "Superseded";
    case "ahead":
    case "pending":
    case "queued":
      return "Upcoming";
    case "skipped":
      return "Skipped";
    default:
      return row.state || "Unknown";
  }
}

export function extractArtifacts(value: unknown, out: string[] = []): string[] {
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Dict)) {
      if (k === "artifact" || k === "artifacts") {
        for (const entry of Array.isArray(v) ? v : [v]) {
          const name = typeof entry === "string" ? entry : entry?.path || entry?.title || entry?.id;
          if (typeof name === "string" && name.trim().length > 0) out.push(name);
        }
      } else {
        extractArtifacts(v, out);
      }
    }
  }
  return Array.from(new Set(out));
}

async function paginateCall(
  client: NiwaClient,
  action: string,
  baseInput: Dict,
  listKey = "items",
  maxPages = 25,
): Promise<Dict[]> {
  const out: Dict[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const res = await client.call<Dict>(action, cursor ? { ...baseInput, cursor } : baseInput);
    const items = Array.isArray(res?.[listKey])
      ? (res[listKey] as Dict[])
      : Array.isArray(res?.entries)
        ? (res.entries as Dict[])
        : Array.isArray(res?.workflows)
          ? (res.workflows as Dict[])
          : Array.isArray(res?.records)
            ? (res.records as Dict[])
            : [];
    out.push(...items);
    const next = typeof res?.nextCursor === "string" && res.nextCursor.length > 0 ? res.nextCursor : undefined;
    if (!next || seen.has(next)) break;
    seen.add(next);
    cursor = next;
  }
  return out;
}

export async function listPstackWorkflows(client: NiwaClient): Promise<PstackWorkflowEntry[]> {
  const items = await paginateCall(client, "workflow.list", { plugin: "pstack", detail: "full", limit: 100 });
  return items
    .filter((f) => f.builtin?.plugin === "pstack" && typeof f.id === "string")
    .map((f) => ({
      id: String(f.id),
      version: String(f.version ?? ""),
      name: String(f.builtin?.name ?? f.name ?? f.id),
      ...(typeof f.description === "string" ? { description: f.description } : {}),
      ...(f.broken === true ? { broken: true } : {}),
    }));
}

export async function loadEntrySchema(
  client: NiwaClient,
  workflows?: readonly PstackWorkflowEntry[],
): Promise<EntryWorkflowSchema> {
  const list = workflows ?? (await listPstackWorkflows(client));
  const candidates = list.filter((w) => w.name === "entry" && !w.broken && w.version.length > 0);
  const first = candidates[0];
  if (candidates.length !== 1 || !first) {
    throw new Error("Could not resolve a single active pstack entry workflow.");
  }
  const info = await client.call<Dict>("workflow.get", { id: first.id });
  const versionEntry = Array.isArray(info?.versions)
    ? info.versions.find((v: Dict) => v.version === first.version)
    : undefined;
  const schema = versionEntry?.input as Dict | undefined;
  const props = schema?.properties as Dict | undefined;
  if (
    !schema ||
    !props ||
    versionEntry?.broken ||
    props.request?.type !== "string" ||
    props.worktrees?.type !== "string" ||
    !["host", "path", "local"].every((k) => props.repo?.properties?.[k]?.type === "string")
  ) {
    throw new Error("Unexpected pstack entry workflow schema.");
  }
  return { id: first.id, version: first.version, schema };
}

export async function inspectRun(client: NiwaClient, run: string): Promise<Dict> {
  const view = await client.call<Dict>("workflow.inspect", { run, includeResult: true, limit: 100 });
  if (view.run && view.run !== run) {
    throw new Error("Inspected run id did not match requested run.");
  }
  await Promise.all(
    ["steps", "sessions", "phases"].map(async (section) => {
      if (view[`${section}HasMore`] || (typeof view[`${section}Total`] === "number" && view[`${section}Total`] > (view[section]?.length ?? 0))) {
        view[section] = await paginateCall(client, "workflow.inspect", { run, section, limit: 100 }, section);
      }
    }),
  );
  return view;
}

export function requestMatchesRun(q: Dict, run: string, view?: Dict): boolean {
  if (q.to?.kind !== "owner" || !q.id) return false;
  const from = q.from;
  if (from?.kind === "run") return from.id === run;
  if (from?.kind === "client" && typeof from.id === "string" && from.id.startsWith("run:")) {
    return from.id === `run:${run}`;
  }
  if (!view) return false;
  if (Array.isArray(view.status?.requests) && view.status.requests.some((r: any) => (r.id ?? r) === q.id)) {
    return true;
  }
  if (from?.kind === "session" && Array.isArray(view.sessions)) {
    return view.sessions.some((s: Dict) => s.id === from.id || s.ref === from.id);
  }
  return false;
}

async function computeQuestionSignature(q: Dict): Promise<string> {
  const raw = JSON.stringify([q.id, q.input, q.to, q.from, q.deadline, q.title, q.question]);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const bytes = new TextEncoder().encode(raw);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
  }
  return raw;
}

export async function verifyDecisionFreshness(client: NiwaClient, decision: StudioDecision): Promise<void> {
  const [openRequests, view] = await Promise.all([
    paginateCall(client, "request.open", { to: { kind: "owner" }, includeInput: true, limit: 100 }, "requests"),
    inspectRun(client, decision.run),
  ]);
  const fresh = openRequests.find((x) => x.id === decision.row.id);
  if (
    !fresh ||
    !requestMatchesRun(fresh, decision.run, view) ||
    (await computeQuestionSignature(fresh)) !== decision.signature
  ) {
    throw new Error("This question changed or was already answered. Reload decisions before retrying.");
  }
}

export async function loadStudioData(
  client: NiwaClient,
  selectedRunId?: string,
): Promise<StudioData> {
  const warnings: string[] = [];
  let viewer: ViewerSummary | null = null;
  try {
    viewer = await client.viewer();
  } catch (err) {
    warnings.push(errorMessage(err));
  }

  const can = (action: string): boolean => {
    if (!viewer) return true;
    if (viewer.isOwner) return true;
    if (!viewer.allowedActions) return false;
    return viewer.allowedActions.includes(action) || viewer.allowedActions.includes("*");
  };

  let workflows: PstackWorkflowEntry[] = [];
  try {
    workflows = await listPstackWorkflows(client);
  } catch (err) {
    warnings.push(errorMessage(err));
  }

  const workflowIds = new Set(workflows.map((w) => w.id));
  const workflowById = new Map(workflows.map((w) => [w.id, w]));

  const fetchRunsByState = async (state: string): Promise<StudioRunRow[]> => {
    const rows: StudioRunRow[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 15; page += 1) {
      const res = await client.call<Dict>("workflow.runs", { state, limit: 100, ...(cursor ? { cursor } : {}) });
      const entries = Array.isArray(res?.entries) ? (res.entries as StudioRunRow[]) : [];
      rows.push(...entries.filter((r) => (r.workflow ? workflowIds.has(r.workflow) : false)));
      if (selectedRunId && rows.some((r) => r.run === selectedRunId)) break;
      if (state === "finished" && rows.length >= 40) break;
      const next = typeof res?.nextCursor === "string" && res.nextCursor.length > 0 ? res.nextCursor : undefined;
      if (!next || seenCursors.has(next)) break;
      seenCursors.add(next);
      cursor = next;
    }
    return rows;
  };

  const [rawRuns, openRequests, entryResult, rolesResult, bennyRecords] = await Promise.all([
    Promise.all(["running", "paused", "finished"].map(fetchRunsByState))
      .then((groups) => groups.flat())
      .catch((err) => {
        warnings.push(errorMessage(err));
        return [] as StudioRunRow[];
      }),
    can("request.open")
      ? paginateCall(
          client,
          "request.open",
          { to: { kind: "owner" }, includeInput: true, limit: 100 },
          "requests",
        ).catch((err) => {
          warnings.push(errorMessage(err));
          return [] as Dict[];
        })
      : Promise.resolve([] as Dict[]),
    loadEntrySchema(client, workflows).catch(() => undefined),
    can("pstack.roles")
      ? client.call<StudioRoles>("pstack.roles", {}).catch(() => null)
      : Promise.resolve(null),
    paginateCall(
      client,
      "niwa.records.read",
      { types: ["benny.reported", "wf.pstack-benny-triage.triaged"], detail: "record", limit: 100 },
      "records",
      4,
    ).catch(() => [] as Dict[]),
  ]);

  const runs = Array.from(new Map(rawRuns.map((r) => [r.run, r])).values()).sort(
    (a, b) => Date.parse(b.requestedAt ?? "") - Date.parse(a.requestedAt ?? ""),
  );
  const active = runs.filter((r) => !isFinishedState(r));
  const recent = runs.filter((r) => isFinishedState(r));

  const selectedRun = selectedRunId ? runs.find((r) => r.run === selectedRunId) : undefined;
  let inspected: Dict | undefined;
  if (selectedRunId) {
    try {
      inspected = await inspectRun(client, selectedRunId);
    } catch (err) {
      warnings.push(errorMessage(err));
    }
  }

  // Match open owner requests to pstack runs
  const decisions: StudioDecision[] = [];
  if (openRequests.length > 0) {
    const inspectedByRun = new Map<string, Dict>();
    if (selectedRunId && inspected) inspectedByRun.set(selectedRunId, inspected);
    const toInspect = active
      .filter((r) => !inspectedByRun.has(r.run))
      .slice(0, 8);
    await Promise.all(
      toInspect.map(async (r) => {
        try {
          const detail = await inspectRun(client, r.run);
          inspectedByRun.set(r.run, detail);
        } catch {
          // Ignore individual inspect errors for background runs
        }
      }),
    );

    for (const q of openRequests) {
      const matchedRuns = runs.filter((r) => requestMatchesRun(q, r.run, inspectedByRun.get(r.run)));
      if (matchedRuns.length === 1 && matchedRuns[0]) {
        decisions.push({
          row: q,
          run: matchedRuns[0].run,
          signature: await computeQuestionSignature(q),
        });
      }
    }
  }

  // Pair Benny reports with triaged records and Benny runs
  const triageRuns = runs.filter((r) => r.workflow && workflowById.get(r.workflow)?.name === "benny-triage");
  const reproduceRuns = runs.filter((r) => r.workflow && workflowById.get(r.workflow)?.name === "benny-reproduce");
  const triagedByReport = new Map<string, Dict>();
  for (const rec of bennyRecords) {
    if (rec.type === "wf.pstack-benny-triage.triaged" && rec.data && typeof rec.data === "object") {
      const key = typeof rec.cause === "string" ? rec.cause : typeof rec.root === "string" ? rec.root : "";
      if (key) triagedByReport.set(key, rec.data as Dict);
    }
  }

  const bennyReports: StudioBennyReport[] = bennyRecords
    .filter((rec) => rec.type === "benny.reported" && rec.data && typeof rec.data === "object")
    .map((rec) => {
      const d = rec.data as Dict;
      const triaged = triagedByReport.get(String(rec.id));
      const repo = d.repo ?? { host: "", path: "" };
      const triageRun = triageRuns.find((r) => r.about?.includes(String(rec.id)) || r.label?.includes(String(rec.id)));
      const reproduceRun = reproduceRuns.find((r) => r.about?.includes(String(rec.id)) || r.label?.includes(String(rec.id)));
      return {
        id: String(rec.id),
        at: typeof rec.at === "number" ? rec.at : Date.parse(String(rec.at ?? "")) || 0,
        report: String(d.report ?? ""),
        ...(typeof d.from === "string" ? { from: d.from } : {}),
        ...(typeof d.source === "string" ? { source: d.source } : {}),
        repo: {
          host: String(repo.host ?? ""),
          path: String(repo.path ?? ""),
          ...(typeof repo.local === "string" ? { local: repo.local } : {}),
        },
        base: String(d.base ?? "main"),
        ...(typeof triaged?.verdict === "string" ? { verdict: triaged.verdict } : {}),
        ...(typeof triaged?.owner === "string" ? { owner: triaged.owner } : {}),
        ...(typeof triaged?.summary === "string" ? { summary: triaged.summary } : {}),
        ...(triaged?.tracker?.id && triaged?.tracker?.url
          ? { tracker: { id: String(triaged.tracker.id), url: String(triaged.tracker.url) } }
          : {}),
        ...(triageRun ? { triageRun } : {}),
        ...(reproduceRun ? { reproduceRun } : {}),
      };
    })
    .sort((a, b) => b.at - a.at);

  const needsDecision = (r: StudioRunRow): boolean => decisions.some((d) => d.run === r.run);
  active.sort((a, b) => Number(needsDecision(b)) - Number(needsDecision(a)));

  return {
    viewer,
    workflows,
    runs,
    active,
    recent,
    ...(entryResult ? { entry: entryResult } : {}),
    decisions,
    bennyReports,
    roles: rolesResult,
    ...(selectedRun ? { selectedRun } : {}),
    ...(inspected ? { inspected } : {}),
    warnings,
    can,
    needsDecision,
  };
}

export async function listGitRoots(client: NiwaClient, previousId?: string): Promise<GitRootCatalog> {
  let savedId = previousId;
  if (savedId === undefined) {
    try {
      const entry = await client.state.get<string>("pstack.selectedRootId");
      if (typeof entry?.value === "string") savedId = entry.value;
    } catch {
      // State storage is optional for screens
    }
  }
  const roots: GitRootItem[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < 20; page += 1) {
    const res: { items: GitRootItem[]; nextCursor: string | null } = await client.call(
      "git.root.list",
      cursor ? { cursor } : {},
    );
    if (!Array.isArray(res?.items)) break;
    for (const root of res.items) {
      if (!root?.id || seen.has(root.id)) continue;
      seen.add(root.id);
      roots.push(root);
    }
    cursor = res.nextCursor;
    if (!cursor) break;
  }
  const selected = (savedId ? roots.find((r) => r.id === savedId) : undefined) ?? roots[0];
  return { roots, selected };
}

export async function resolveGitRoot(
  client: NiwaClient,
  selected: GitRootItem,
): Promise<{
  readonly repo: { readonly host: string; readonly path: string; readonly local: string };
  readonly base: string;
  readonly worktrees: string;
}> {
  const result = await client.call<{ root: GitRootItem; local: string; worktreesRoot: string }>(
    "git.root.resolve",
    { id: selected.id, rev: selected.rev },
  );
  if (!result?.local || !result?.worktreesRoot || result.root?.id !== selected.id) {
    throw new Error("Project binding changed. Re-select the project before starting.");
  }
  const { remote, base, name } = result.root;
  const fallbackPath = name.trim().replace(/[\s*@:{}%/\\]+/g, "-") || "repo";
  return {
    repo: remote
      ? { host: remote.host, path: remote.path, local: result.local }
      : { host: "local", path: fallbackPath, local: result.local },
    base,
    worktrees: result.worktreesRoot,
  };
}

export function splitRepoRef(rawRepo: string): { readonly host: string; readonly path: string } | null {
  const trimmed = rawRepo.trim().replace(/^\/+|\/+$/g, "");
  const slash = trimmed.indexOf("/");
  if (slash <= 0 || slash >= trimmed.length - 1) return null;
  return {
    host: trimmed.slice(0, slash),
    path: trimmed.slice(slash + 1),
  };
}

export async function loadPrProvenance(
  client: NiwaClient,
  input: { readonly repo: string; readonly number: number; readonly head?: string },
): Promise<{ readonly binding?: PrBindingData; readonly head?: string }> {
  const parsed = splitRepoRef(input.repo);
  if (!parsed) throw new Error("Invalid repository identifier.");

  let head = input.head?.trim();
  if (!head) {
    try {
      const pr = await client.call<Dict>("forge.pr.read", { repo: parsed, number: input.number });
      const candidate =
        pr?.head ?? pr?.headSha ?? pr?.pr?.head ?? pr?.pr?.headSha ?? pr?.pr?.sha ?? pr?.sha;
      if (typeof candidate === "string" && /^[0-9a-f]{40}([0-9a-f]{24})?$/i.test(candidate)) {
        head = candidate.toLowerCase();
      }
    } catch {
      // Forge read may be unavailable or denied; fall through cleanly
    }
  }
  if (!head) return {};

  const res = await client.call<{ binding?: PrBindingData }>("pstack.pr.binding", {
    repo: parsed,
    number: input.number,
    head,
  });
  return {
    head,
    ...(res?.binding ? { binding: res.binding } : {}),
  };
}

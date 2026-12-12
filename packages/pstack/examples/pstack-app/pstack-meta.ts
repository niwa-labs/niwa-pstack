/**
 * Pure domain helpers for Pstack Workbench: playbook stage classification, project profile management,
 * entry payload construction, and owner request normalization.
 */

export type StageId = "discovery" | "design" | "delivery" | "review" | "evaluation" | "automation";

export interface StageSpec {
  readonly id: StageId;
  readonly label: string;
  readonly short: string;
}

export const STAGES: readonly StageSpec[] = [
  { id: "discovery", label: "Discovery & Framing", short: "Discovery" },
  { id: "design", label: "Design & Specs", short: "Design" },
  { id: "delivery", label: "Delivery & Fixing", short: "Delivery" },
  { id: "review", label: "Review & Shipping", short: "Review" },
  { id: "evaluation", label: "Evaluation & Verification", short: "Eval" },
  { id: "automation", label: "Automation", short: "Auto" },
];

const PLAYBOOK_STAGE: Readonly<Record<string, StageId>> = {
  reframe: "discovery",
  investigation: "discovery",
  "trace-forensics": "discovery",
  "runtime-forensics": "discovery",
  "session-pickup": "discovery",
  statechart: "design",
  prototype: "design",
  "multi-phase-plan": "design",
  "authoring-a-skill": "design",
  feature: "delivery",
  "bug-fix": "delivery",
  refactoring: "delivery",
  "perf-issue": "delivery",
  "visual-parity": "delivery",
  hillclimb: "delivery",
  "autonomous-run": "delivery",
  "autopilot-full": "delivery",
  "autopilot-stack": "delivery",
  "opening-a-pr": "review",
  babysit: "review",
  shipping: "review",
  "pause-safely": "review",
  "worktree-cleanup": "review",
  eval: "evaluation",
  "no-prose": "evaluation",
  suite: "evaluation",
  "upstream-sync": "evaluation",
  "benny-triage": "automation",
  "benny-reproduce": "automation",
};

export interface PstackWorkflowItem {
  readonly id: string;
  readonly description: string;
  readonly version: string;
  readonly builtin?: { readonly plugin: string; readonly name: string };
  readonly broken?: true;
  readonly phases?: ReadonlyArray<{ readonly title: string }>;
}

export interface ProjectProfile {
  readonly id: string;
  readonly label: string;
  readonly host: string;
  readonly path: string;
  readonly local: string;
  readonly worktrees: string;
  readonly base: string;
}

export interface OrchestratorFlags {
  readonly reframe: boolean;
  readonly noProse: boolean;
  readonly confirm: boolean;
  readonly dryRun: boolean;
}

export interface NormalizedRequest {
  readonly id: string;
  readonly prompt: string;
  readonly runId?: string;
  readonly kind: "choice" | "text";
  readonly options: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly createdAt?: string;
}

export function stageOfPlaybook(name: string): StageId {
  return PLAYBOOK_STAGE[name] ?? "delivery";
}

export function isPstackWorkflow(item: PstackWorkflowItem): boolean {
  return item.builtin?.plugin === "pstack";
}

export function groupPstackPlaybooks(
  items: readonly PstackWorkflowItem[],
  query: string,
  stageFilter: StageId | "all",
): Array<{ readonly stage: StageSpec; readonly items: readonly PstackWorkflowItem[] }> {
  const q = query.trim().toLowerCase();
  const playbooks = items.filter((item) => {
    if (!isPstackWorkflow(item)) return false;
    const name = item.builtin?.name ?? "";
    if (name === "entry") return false;
    const stage = stageOfPlaybook(name);
    if (stageFilter !== "all" && stage !== stageFilter) return false;
    if (!q) return true;
    return `${name} ${item.description} ${item.id}`.toLowerCase().includes(q);
  });

  const groups: Array<{ readonly stage: StageSpec; readonly items: readonly PstackWorkflowItem[] }> = [];
  for (const stage of STAGES) {
    const matched = playbooks
      .filter((item) => stageOfPlaybook(item.builtin?.name ?? "") === stage.id)
      .sort((a, b) => (a.builtin?.name ?? "").localeCompare(b.builtin?.name ?? ""));
    if (matched.length > 0) groups.push({ stage, items: matched });
  }
  return groups;
}

/** Upsert a recent project profile, deduplicated by local path and capped at 8 entries. */
export function upsertRecentProject(
  existing: readonly ProjectProfile[],
  next: ProjectProfile,
  limit = 8,
): ProjectProfile[] {
  const normalizedLocal = next.local.trim();
  const label = next.label.trim() || next.path.trim() || normalizedLocal.split("/").filter(Boolean).at(-1) || "Project";
  const cleaned: ProjectProfile = {
    id: next.id || normalizedLocal,
    label,
    host: next.host.trim(),
    path: next.path.trim(),
    local: normalizedLocal,
    worktrees: next.worktrees.trim(),
    base: next.base.trim() || "main",
  };
  const rest = existing.filter((item) => item.local.trim() !== normalizedLocal);
  return [cleaned, ...rest].slice(0, limit);
}

/** Validate and build arguments matching `pstack-entry`'s strict Zod input schema. */
export function buildEntryPayload(opts: {
  request: string;
  project: ProjectProfile;
  flags: OrchestratorFlags;
  playbook?: string;
  more?: Record<string, unknown>;
}): { readonly ok: true; readonly args: Record<string, unknown> } | { readonly ok: false; readonly error: string } {
  const request = opts.request.trim();
  if (!request) return { ok: false, error: "Describe what you want pstack to do." };
  const host = opts.project.host.trim();
  const path = opts.project.path.trim();
  const local = opts.project.local.trim();
  const worktrees = opts.project.worktrees.trim();
  const base = opts.project.base.trim() || "main";
  if (!local) return { ok: false, error: "Set the local repository path before launching." };
  if (!host || !path) return { ok: false, error: "Set the forge host and repository path (e.g. gitlab.example.com and group/repo)." };
  if (!worktrees) return { ok: false, error: "Set the Niwa worktrees directory path (<home>/worktrees)." };

  const args: Record<string, unknown> = {
    request,
    repo: { host, path, local },
    worktrees,
    base,
    ...(opts.playbook ? { playbook: opts.playbook } : {}),
    ...(opts.more && Object.keys(opts.more).length > 0 ? { more: opts.more } : {}),
    ...(opts.flags.reframe ? { reframe: true } : {}),
    ...(opts.flags.noProse ? { noProse: true } : {}),
    ...(opts.flags.confirm ? { confirm: true } : {}),
    ...(opts.flags.dryRun ? { dryRun: true } : {}),
  };
  return { ok: true, args };
}

/** Normalize raw `request.open` payloads into a consistent UI structure linked to run IDs. */
export function normalizeOpenRequests(raw: unknown): NormalizedRequest[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? ((raw as { requests?: unknown; items?: unknown }).requests ?? (raw as { items?: unknown }).items)
      : [];
  if (!Array.isArray(list)) return [];

  const normalized: NormalizedRequest[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id : undefined;
    if (!id) continue;

    const from = obj.from as { kind?: unknown; id?: unknown } | undefined;
    const fromId = typeof from?.id === "string" ? from.id : undefined;
    const runId = fromId?.startsWith("run:") ? fromId.slice(4) : undefined;

    const prompt =
      typeof obj.prompt === "string"
        ? obj.prompt
        : typeof obj.question === "string"
          ? obj.question
          : typeof obj.title === "string"
            ? obj.title
            : "Decision requested by workflow";

    const rawOptions = Array.isArray(obj.options)
      ? obj.options
      : obj.kind && typeof obj.kind === "object" && Array.isArray((obj.kind as { options?: unknown }).options)
        ? ((obj.kind as { options: unknown[] }).options)
        : [];
    const options: Array<{ id: string; label: string }> = [];
    for (const opt of rawOptions) {
      if (typeof opt === "string") {
        options.push({ id: opt, label: opt });
      } else if (opt && typeof opt === "object") {
        const entry = opt as Record<string, unknown>;
        const optId = typeof entry.id === "string" ? entry.id : typeof entry.value === "string" ? entry.value : undefined;
        if (optId) {
          const optLabel = typeof entry.label === "string" ? entry.label : optId;
          options.push({ id: optId, label: optLabel });
        }
      }
    }

    normalized.push({
      id,
      prompt,
      ...(runId ? { runId } : {}),
      kind: options.length > 0 ? "choice" : "text",
      options,
      ...(typeof obj.createdAt === "string" ? { createdAt: obj.createdAt } : {}),
    });
  }
  return normalized;
}

/** Format an elapsed duration cleanly for tabular display. */
export function formatRunDuration(startedAt?: string, finishedAt?: string, nowMs = Date.now()): string {
  if (!startedAt) return "-";
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return "-";
  const end = finishedAt ? Date.parse(finishedAt) : nowMs;
  const ms = Math.max(0, (Number.isFinite(end) ? end : nowMs) - start);
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `${String(secs)}s`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  if (mins < 60) return `${String(mins)}m ${String(remSecs).padStart(2, "0")}s`;
  const hrs = Math.floor(mins / 60);
  return `${String(hrs)}h ${String(mins % 60).padStart(2, "0")}m`;
}

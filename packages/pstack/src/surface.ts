/**
 * Surface sources, glance slices, and UI module manifest for `@niwa-labs/niwa-pstack`.
 *
 * Pure server module (zero React or browser UI imports):
 * - `pstack.runs`: projects pstack workflow runs (`workflow.run.*`, phases, steps, and
 *   `pstack.pr.bound` provenance), keyed by run id, invalidating on `workflow.run.*`
 *   and `pstack.pr.bound`.
 * - `pstack.benny`: projects `benny.reported` issue reports joined with `benny-triage`
 *   and `benny-reproduce` runs, keyed by report record id, invalidating on `benny.reported`
 *   and `workflow.run.*`. Redacts raw untrusted report text for `publicLine` and `model`.
 */

import { fileURLToPath } from "node:url";
import { z } from "zod";

import type { JournalReader, RecordTypeName, Seq, StoredRecord } from "@niwa-labs/niwa/core";
import {
  boundProgressTree,
  computeKimiCpm,
  defineSlice,
  defineSource,
  defineUiModule,
  medianPositiveInt,
  redactProgressForAudience,
  target,
  type Change,
  type Commit,
  type Item,
  type KimiSegmentCoverage,
  type KimiSegmentInput,
  type Measure,
  type ProgressBottleneck,
  type ProgressNode,
  type ProgressNodeState,
  type ProgressSummary,
  type ReadContext,
  type ReadSnapshot,
  type ResolvedScope,
  type Severity,
  type SliceSpec,
  type Source,
  type UiModule,
} from "@niwa-labs/niwa/surface/contract";

import { BENNY, GATED, UNGATED } from "./catalog.ts";

// ---------------------------------------------------------------------------
// Constants & Record Types
// ---------------------------------------------------------------------------

const PSTACK_BUILTIN_NAMES = new Set<string>([
  ...GATED.map((b) => b.name),
  ...BENNY.map((b) => b.name),
  ...UNGATED.map((b) => b.name),
  "feature-with-research",
  "entry-with-research",
  "suite-with-research",
]);

const PLAYBOOK_STAGES: Readonly<Record<string, string>> = {
  entry: "routing",
  reframe: "discovery",
  investigation: "discovery",
  "runtime-forensics": "discovery",
  "trace-forensics": "discovery",
  "session-pickup": "discovery",
  "multi-phase-plan": "design",
  prototype: "design",
  statechart: "design",
  feature: "delivery",
  "bug-fix": "delivery",
  "perf-issue": "delivery",
  refactoring: "delivery",
  "visual-parity": "delivery",
  "authoring-a-skill": "delivery",
  "autopilot-stack": "delivery",
  "autopilot-full": "delivery",
  "autonomous-run": "delivery",
  "opening-a-pr": "shipping",
  babysit: "shipping",
  shipping: "shipping",
  "worktree-cleanup": "operations",
  "pause-safely": "operations",
  "upstream-sync": "operations",
  eval: "evaluation",
  "no-prose": "evaluation",
  suite: "evaluation",
  "benny-triage": "benny",
  "benny-reproduce": "benny",
};

const RUN_QUERY_TYPES = [
  "workflow.registered",
  "workflow.run.requested",
  "workflow.run.started",
  "workflow.run.paused",
  "workflow.run.pause-requested",
  "workflow.run.continued",
  "workflow.run.finished",
  "workflow.run.superseded",
  "workflow.phase.entered",
  "workflow.phase.left",
  "workflow.step.phase",
  "workflow.step.started",
  "workflow.step.settled",
  "workflow.step.stopped",
  "pstack.pr.bound",
  "request.created",
  "request.answered",
  "request.cancelled",
  "request.expired",
  "session.started",
  "session.turn-started",
  "session.turn-ended",
  "session.tool.delta",
] as readonly string[];

const BENNY_QUERY_TYPES = [
  "benny.reported",
  "wf.pstack-benny-triage.triaged",
  "workflow.registered",
  "workflow.run.requested",
  "workflow.run.started",
  "workflow.run.paused",
  "workflow.run.finished",
  "workflow.run.superseded",
  "pstack.pr.bound",
] as readonly string[];

// ---------------------------------------------------------------------------
// Public Row & SafeRow Types
// ---------------------------------------------------------------------------

export interface PstackPrLink {
  readonly host: string;
  readonly path: string;
  readonly number: number;
  readonly head: string;
  readonly branch: string;
}

export interface PstackRunRow {
  readonly run: string;
  readonly workflow?: string;
  readonly playbook?: string;
  readonly stage: string;
  readonly label: string;
  readonly directory?: string;
  readonly state: "running" | "paused" | "finished";
  readonly outcomeStatus?: "done" | "failed" | "cancelled" | "superseded";
  readonly pauseReason?: string;
  readonly currentPhase?: string;
  readonly phaseIndex?: number;
  readonly phaseTotal?: number;
  readonly waitingRequestId?: string;
  readonly pr?: PstackPrLink;
  readonly progress: ProgressSummary;
  readonly requestedAt: number;
  readonly updatedAt: number;
}

export interface PstackRunSafeRow extends PstackRunRow {
  readonly redacted: boolean;
}

export type BennyReportStatus =
  | "reported"
  | "triaging"
  | "triaged"
  | "reproducing"
  | "verified"
  | "unverified"
  | "not-reproduced"
  | "blocked"
  | "existing-fix"
  | "failed";

export interface PstackBennyRow {
  readonly id: string;
  readonly reportedAt: number;
  readonly updatedAt: number;
  readonly repoHost: string;
  readonly repoPath: string;
  readonly base: string;
  readonly from?: string;
  readonly source?: string;
  readonly reportText?: string;
  readonly status: BennyReportStatus;
  readonly verdict?: "bug" | "performance" | "other";
  readonly owner?: string;
  readonly summary?: string;
  readonly tracker?: { readonly id: string; readonly url: string };
  readonly triageRun?: string;
  readonly reproduceRun?: string;
  readonly pr?: { readonly host: string; readonly path: string; readonly number: number };
}

export interface PstackBennySafeRow extends PstackBennyRow {
  readonly redacted: boolean;
}

export interface PstackSurfaces {
  readonly sources: {
    readonly runs: Source<string, PstackRunRow, PstackRunSafeRow>;
    readonly benny: Source<string, PstackBennyRow, PstackBennySafeRow>;
  };
  readonly slices: readonly SliceSpec<any>[];
  readonly uiModule: UiModule;
}

// ---------------------------------------------------------------------------
// Helpers for Defensive Journal Reading
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asPositiveInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function readRecordsAt(
  journal: JournalReader | undefined,
  types: readonly string[],
  maxSeq: number,
): StoredRecord[] {
  if (!journal || maxSeq <= 0) return [];
  const all = journal.since(0 as Seq, types as unknown as RecordTypeName[]);
  return all.filter((rec) => Number(rec.seq) <= maxSeq);
}

function normalizePlaybookName(raw: string): string {
  return raw.replace(/-with-research$/, "");
}

function playbookFromFile(file: string | undefined): string | undefined {
  if (!file) return undefined;
  const normalized = file.replaceAll("\\", "/");
  if (!normalized.includes("/pstack/")) return undefined;
  const base = normalized.split("/").at(-1)?.replace(/\.[cm]?ts$/, "");
  if (base && PSTACK_BUILTIN_NAMES.has(base)) {
    return normalizePlaybookName(base);
  }
  return undefined;
}

function stageOf(playbook: string | undefined): string {
  if (!playbook) return "delivery";
  return PLAYBOOK_STAGES[normalizePlaybookName(playbook)] ?? "delivery";
}

function truncateLine(text: string, max = 110): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

function runIdFromAddress(addr: unknown): string | undefined {
  const obj = asRecord(addr);
  if (!obj) return undefined;
  const kind = asString(obj.kind);
  const id = asString(obj.id);
  if (!kind || !id) return undefined;
  if (kind === "run") return id;
  if (kind === "client" && id.startsWith("run:")) return id.slice(4);
  return undefined;
}

function requestIdFromStepWait(wait: unknown, resource: unknown): string | undefined {
  const w = asRecord(wait);
  if (w) {
    if (w.kind === "request") {
      const reqId = asString(w.requestId);
      if (reqId) return reqId;
    }
    if (w.kind === "any" && Array.isArray(w.sources)) {
      for (const src of w.sources) {
        const s = asRecord(src);
        if (s?.kind === "request") {
          const reqId = asString(s.requestId);
          if (reqId) return reqId;
        }
      }
    }
  }
  const r = asRecord(resource);
  if (r?.kind === "request") {
    return asString(r.id);
  }
  return undefined;
}

function matchesProjectRoot(rootPath: string | undefined, directory: string | undefined): boolean {
  if (!rootPath) return true;
  if (!directory) return true;
  const normRoot = rootPath.replace(/\/+$/, "");
  const normDir = directory.replace(/\/+$/, "");
  return normDir === normRoot || normDir.startsWith(`${normRoot}/`);
}

function extractPrBound(data: unknown): { run: string; pr: PstackPrLink } | undefined {
  const obj = asRecord(data);
  if (!obj) return undefined;
  const run = asString(obj.run);
  const repo = asRecord(obj.repo);
  const host = asString(repo?.host);
  const path = asString(repo?.path);
  const number = asPositiveInt(obj.number);
  const head = asString(obj.head);
  const worktree = asRecord(obj.worktree);
  const branch = asString(worktree?.branch) ?? "";
  if (!run || !host || !path || !number || !head) return undefined;
  return { run, pr: { host, path, number, head, branch } };
}

function sessionRefFromStep(wait: unknown, resource: unknown): string | undefined {
  const r = asRecord(resource);
  if (r?.kind === "session") {
    const id = asString(r.id) ?? asString(r.session);
    if (id) return id;
  }
  const w = asRecord(wait);
  if (w) {
    if (w.kind === "session") {
      const id = asString(w.session) ?? asString(w.id);
      if (id) return id;
    }
    if (w.kind === "any" && Array.isArray(w.sources)) {
      for (const src of w.sources) {
        const s = asRecord(src);
        if (s?.kind === "session") {
          const id = asString(s.session) ?? asString(s.id);
          if (id) return id;
        }
      }
    }
  }
  return undefined;
}

function phaseSlug(phase: string): string {
  const slug = phase
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "phase";
}

// ---------------------------------------------------------------------------
// `pstack.runs` Folding
// ---------------------------------------------------------------------------

interface MutableRunStep {
  key: string;
  phase?: string;
  branch?: string;
  state: ProgressNodeState;
  sessionId?: string;
  waitingRequestId?: string;
  startedAt: number;
}

interface MutableSessionTelemetry {
  id: string;
  stepKey?: string;
  phase?: string;
  rounds: Set<string>;
  turns: Set<number>;
  calls: Map<string, { tool: string; status: string; started: number; ended?: number }>;
  hasExact: boolean;
  hasTurnFallback: boolean;
  hasLowerBound: boolean;
  activeTurn: boolean;
}

interface MutableRun {
  run: string;
  workflow?: string;
  file?: string;
  playbook?: string;
  label?: string;
  directory?: string;
  state: "running" | "paused" | "finished";
  outcomeStatus?: "done" | "failed" | "cancelled" | "superseded";
  pauseReason?: string;
  pausedStepKey?: string;
  declaredPhases: string[];
  enteredPhases: string[];
  completedPhases: Set<string>;
  activePhases: Map<string, string>;
  lastPhase?: string;
  stepPhaseMap: Map<string, string>;
  steps: Map<string, MutableRunStep>;
  sessions: Map<string, MutableSessionTelemetry>;
  stepRequests: Map<string, string>;
  pr?: PstackPrLink;
  requestedAt: number;
  updatedAt: number;
}

function ensureSessionTelemetry(
  entry: MutableRun,
  sessionKey: string,
  meta: { readonly stepKey?: string; readonly phase?: string } = {},
): MutableSessionTelemetry {
  let tel = entry.sessions.get(sessionKey);
  if (!tel) {
    tel = {
      id: sessionKey,
      ...(meta.stepKey === undefined ? {} : { stepKey: meta.stepKey }),
      ...(meta.phase === undefined ? {} : { phase: meta.phase }),
      rounds: new Set(),
      turns: new Set(),
      calls: new Map(),
      hasExact: false,
      hasTurnFallback: false,
      hasLowerBound: false,
      activeTurn: false,
    };
    entry.sessions.set(sessionKey, tel);
  } else {
    if (meta.stepKey !== undefined && tel.stepKey === undefined) tel.stepKey = meta.stepKey;
    if (meta.phase !== undefined && tel.phase === undefined) tel.phase = meta.phase;
  }
  return tel;
}

function activeToolFromTelemetry(tels: readonly MutableSessionTelemetry[]): string | undefined {
  let latestTool: string | undefined;
  let latestStarted = -1;
  for (const tel of tels) {
    for (const call of tel.calls.values()) {
      if (call.status !== "pending") continue;
      if (call.started >= latestStarted) {
        latestStarted = call.started;
        latestTool = call.tool;
      }
    }
  }
  return latestTool;
}

function aggregateTelemetryCoverage(tels: readonly MutableSessionTelemetry[]): {
  readonly rounds: number;
  readonly turns: number;
  readonly calls: number;
  readonly hasTelemetry: boolean;
  readonly coverage: KimiSegmentCoverage;
} {
  let rounds = 0;
  let turns = 0;
  let calls = 0;
  let hasLowerBound = false;
  let hasTurnFallback = false;
  let hasExact = false;

  for (const tel of tels) {
    rounds += tel.rounds.size;
    turns += tel.turns.size;
    calls += tel.calls.size;
    if (tel.hasLowerBound) hasLowerBound = true;
    else if (tel.hasTurnFallback || (tel.rounds.size === 0 && tel.turns.size > 0)) hasTurnFallback = true;
    else if (tel.hasExact || tel.rounds.size > 0) hasExact = true;
  }

  const hasTelemetry = rounds > 0 || turns > 0 || calls > 0 || hasLowerBound || hasTurnFallback || hasExact;
  const coverage: KimiSegmentCoverage = hasLowerBound
    ? "lower-bound"
    : hasTurnFallback
      ? "turn-fallback"
      : "exact";
  return { rounds, turns, calls, hasTelemetry, coverage };
}

interface PstackHistoricalSamples {
  readonly runCalls: number[];
  readonly runRounds: number[];
  readonly phaseCalls: Map<string, number[]>;
  readonly phaseRounds: Map<string, number[]>;
}

interface PstackHistoricalMedians {
  readonly runCalls?: number;
  readonly runRounds?: number;
  readonly phaseCalls: ReadonlyMap<string, number>;
  readonly phaseRounds: ReadonlyMap<string, number>;
}

function resolvePstackHistKey(
  entry: MutableRun,
  pstackWorkflows: ReadonlyMap<string, string>,
): string | undefined {
  const registered = entry.workflow ? pstackWorkflows.get(entry.workflow) : undefined;
  const fromFile = playbookFromFile(entry.file);
  return registered ?? fromFile ?? entry.workflow;
}

function collectPstackHistory(
  runs: ReadonlyMap<string, MutableRun>,
  pstackWorkflows: ReadonlyMap<string, string>,
): Map<string, Map<string, PstackHistoricalSamples>> {
  // Keyed by histKey -> runId -> samples contributed by that completed run (so a run can exclude itself).
  const byHistKey = new Map<string, Map<string, PstackHistoricalSamples>>();

  for (const entry of runs.values()) {
    if (entry.state !== "finished" || entry.outcomeStatus !== "done") continue;
    const histKey = resolvePstackHistKey(entry, pstackWorkflows);
    if (!histKey) continue;

    const allTels = [...entry.sessions.values()];
    const overall = aggregateTelemetryCoverage(allTels);
    if (!overall.hasTelemetry) continue;

    const phaseOrder: string[] =
      entry.declaredPhases.length > 0 ? [...entry.declaredPhases] : [...entry.enteredPhases];
    const fallbackPhase = entry.lastPhase ?? phaseOrder[0];
    const telsByPhase = new Map<string, MutableSessionTelemetry[]>();
    for (const tel of allTels) {
      const p = tel.phase ?? (tel.stepKey ? entry.steps.get(tel.stepKey)?.phase : undefined) ?? fallbackPhase;
      if (!p) continue;
      const list = telsByPhase.get(p) ?? [];
      list.push(tel);
      telsByPhase.set(p, list);
    }

    const phaseCalls = new Map<string, number[]>();
    const phaseRounds = new Map<string, number[]>();
    for (const [phase, tels] of telsByPhase) {
      const agg = aggregateTelemetryCoverage(tels);
      if (agg.calls > 0) phaseCalls.set(phase, [agg.calls]);
      if (agg.rounds > 0) phaseRounds.set(phase, [agg.rounds]);
    }

    let perRun = byHistKey.get(histKey);
    if (!perRun) {
      perRun = new Map();
      byHistKey.set(histKey, perRun);
    }
    perRun.set(entry.run, {
      runCalls: overall.calls > 0 ? [overall.calls] : [],
      runRounds: overall.rounds > 0 ? [overall.rounds] : [],
      phaseCalls,
      phaseRounds,
    });
  }

  return byHistKey;
}

function computePstackHistoricalMedians(
  historyByKey: ReadonlyMap<string, ReadonlyMap<string, PstackHistoricalSamples>>,
  histKey: string | undefined,
  excludeRunId: string,
): PstackHistoricalMedians | undefined {
  if (!histKey) return undefined;
  const perRun = historyByKey.get(histKey);
  if (!perRun || perRun.size === 0) return undefined;

  const runCallsSamples: number[] = [];
  const runRoundsSamples: number[] = [];
  const phaseCallsSamples = new Map<string, number[]>();
  const phaseRoundsSamples = new Map<string, number[]>();

  for (const [runId, sample] of perRun) {
    if (runId === excludeRunId) continue;
    runCallsSamples.push(...sample.runCalls);
    runRoundsSamples.push(...sample.runRounds);
    for (const [phase, vals] of sample.phaseCalls) {
      const list = phaseCallsSamples.get(phase) ?? [];
      list.push(...vals);
      phaseCallsSamples.set(phase, list);
    }
    for (const [phase, vals] of sample.phaseRounds) {
      const list = phaseRoundsSamples.get(phase) ?? [];
      list.push(...vals);
      phaseRoundsSamples.set(phase, list);
    }
  }

  const runCalls = medianPositiveInt(runCallsSamples);
  const runRounds = medianPositiveInt(runRoundsSamples);
  const phaseCalls = new Map<string, number>();
  for (const [phase, vals] of phaseCallsSamples) {
    const med = medianPositiveInt(vals);
    if (med !== undefined) phaseCalls.set(phase, med);
  }
  const phaseRounds = new Map<string, number>();
  for (const [phase, vals] of phaseRoundsSamples) {
    const med = medianPositiveInt(vals);
    if (med !== undefined) phaseRounds.set(phase, med);
  }

  if (
    runCalls === undefined &&
    runRounds === undefined &&
    phaseCalls.size === 0 &&
    phaseRounds.size === 0
  ) {
    return undefined;
  }
  return {
    ...(runCalls === undefined ? {} : { runCalls }),
    ...(runRounds === undefined ? {} : { runRounds }),
    phaseCalls,
    phaseRounds,
  };
}

function buildPstackRunProgress(
  entry: MutableRun,
  stage: string,
  label: string,
  currentPhase: string | undefined,
  waitingRequestId: string | undefined,
  history?: PstackHistoricalMedians,
): ProgressSummary {
  const phaseOrder: string[] =
    entry.declaredPhases.length > 0 ? [...entry.declaredPhases] : [...entry.enteredPhases];
  for (const st of entry.steps.values()) {
    if (st.phase && !phaseOrder.includes(st.phase)) phaseOrder.push(st.phase);
  }
  for (const tel of entry.sessions.values()) {
    if (tel.phase && !phaseOrder.includes(tel.phase)) phaseOrder.push(tel.phase);
  }

  const allTels = [...entry.sessions.values()];
  const runTelSummary = aggregateTelemetryCoverage(allTels);
  const useRealized = runTelSummary.hasTelemetry;

  // Map steps and sessions into phases.
  const activePhaseSet = new Set(entry.activePhases.values());
  const currentPhaseIdx = currentPhase !== undefined ? phaseOrder.indexOf(currentPhase) : -1;

  const phaseState = (phase: string, idx: number, phaseSteps: readonly MutableRunStep[]): ProgressNodeState => {
    if (entry.state === "finished") {
      if (entry.outcomeStatus === "done") return "done";
      if (entry.outcomeStatus === "failed") {
        if (phase === currentPhase || phaseSteps.some((s) => s.state === "failed")) return "failed";
        if (entry.completedPhases.has(phase) || (currentPhaseIdx >= 0 && idx < currentPhaseIdx)) return "done";
        return "skipped";
      }
      if (entry.completedPhases.has(phase)) return "done";
      return "skipped";
    }

    if (entry.state === "paused" && (phase === currentPhase || activePhaseSet.has(phase))) {
      return "blocked";
    }
    if (activePhaseSet.has(phase) || phase === currentPhase) {
      if (waitingRequestId !== undefined && phase === currentPhase) return "waiting";
      if (phaseSteps.some((s) => s.state === "blocked")) return "blocked";
      if (phaseSteps.some((s) => s.state === "failed")) return "failed";
      return "active";
    }
    if (entry.completedPhases.has(phase) || (currentPhaseIdx >= 0 && idx < currentPhaseIdx)) {
      return "done";
    }
    if (phaseSteps.length > 0 && phaseSteps.every((s) => s.state === "done")) {
      return "done";
    }
    return "waiting";
  };

  if (phaseOrder.length === 0) {
    const state: ProgressNodeState =
      entry.state === "finished"
        ? entry.outcomeStatus === "failed"
          ? "failed"
          : entry.outcomeStatus === "cancelled" || entry.outcomeStatus === "superseded"
            ? "skipped"
            : "done"
        : entry.state === "paused"
          ? "blocked"
          : waitingRequestId !== undefined
            ? "waiting"
            : "active";
    const activeTool = state === "active" ? activeToolFromTelemetry(allTels) : undefined;
    const segs: KimiSegmentInput[] = [
      {
        id: stage,
        title: label,
        state,
        ...(useRealized
          ? {
              rounds: runTelSummary.rounds,
              turns: runTelSummary.turns,
              toolCalls: runTelSummary.calls,
              coverage: runTelSummary.coverage,
            }
          : { steps: 1 }),
      },
    ];
    const cpm = computeKimiCpm(segs, useRealized ? {} : { preferredUnit: "steps" });
    const nodeRounds = cpm.unit === "turns" ? runTelSummary.turns : runTelSummary.rounds;
    const node: ProgressNode = {
      id: stage,
      title: label,
      state,
      ...(cpm.criticalSet.has(stage) ? { critical: true } : {}),
      ...(nodeRounds > 0 ? { rounds: nodeRounds } : {}),
      ...(runTelSummary.calls > 0 ? { toolCalls: runTelSummary.calls } : {}),
      ...(activeTool !== undefined ? { activeTool } : {}),
    };
    return {
      unit: cpm.unit,
      criticalSteps: cpm.criticalSteps,
      totalWork: cpm.totalWork,
      parallelism: cpm.parallelism,
      ...(runTelSummary.calls > 0 ? { toolCalls: runTelSummary.calls } : {}),
      ...(history?.runCalls !== undefined ? { estimatedCalls: history.runCalls } : {}),
      ...(history?.runRounds !== undefined ? { estimatedRounds: history.runRounds } : {}),
      ...(history?.runCalls !== undefined || history?.runRounds !== undefined
        ? { estimateSource: "history" as const }
        : {}),
      ...(cpm.bottlenecks[0] !== undefined ? { bottleneck: cpm.bottlenecks[0] } : {}),
      tree: boundProgressTree([node], { mode: "owner" }),
    };
  }

  // Group steps and session telemetry by phase.
  const stepsByPhase = new Map<string, MutableRunStep[]>();
  const telsByPhase = new Map<string, MutableSessionTelemetry[]>();
  const telByStep = new Map<string, MutableSessionTelemetry[]>();
  const fallbackPhase = currentPhase ?? phaseOrder[0]!;

  for (const st of entry.steps.values()) {
    const p = st.phase ?? fallbackPhase;
    const list = stepsByPhase.get(p) ?? [];
    list.push(st);
    stepsByPhase.set(p, list);
  }
  for (const tel of allTels) {
    if (tel.stepKey !== undefined) {
      const list = telByStep.get(tel.stepKey) ?? [];
      list.push(tel);
      telByStep.set(tel.stepKey, list);
    }
    const p = tel.phase ?? (tel.stepKey ? entry.steps.get(tel.stepKey)?.phase : undefined) ?? fallbackPhase;
    const list = telsByPhase.get(p) ?? [];
    list.push(tel);
    telsByPhase.set(p, list);
  }

  // Track downstream unstarted phases so a future waiting sink never steals bottleneck from an active upstream phase.
  const futureUnstartedIds = new Set<string>();
  let seenUnfinished = false;
  const computedPhaseStates = phaseOrder.map((phase, i) => {
    const pSteps = stepsByPhase.get(phase) ?? [];
    const st = phaseState(phase, i, pSteps);
    const pId = `phase:${phaseSlug(phase)}`;
    if (seenUnfinished && st === "waiting" && pSteps.length === 0) {
      futureUnstartedIds.add(pId);
    }
    if (st !== "done" && st !== "skipped") {
      seenUnfinished = true;
    }
    return st;
  });

  // Build Kimi CPM DAG across phases and parallel steps/sessions inside each phase.
  const segments: KimiSegmentInput[] = [];
  const segIdByPhase = new Map<string, string>();
  const segIdsByPhase = new Map<string, string[]>();
  let prevPhaseTerminalIds: string[] = [];

  for (let i = 0; i < phaseOrder.length; i += 1) {
    const phase = phaseOrder[i]!;
    const pId = `phase:${phaseSlug(phase)}`;
    segIdByPhase.set(phase, pId);
    const pSteps = stepsByPhase.get(phase) ?? [];
    const pTels = telsByPhase.get(phase) ?? [];
    const pState = computedPhaseStates[i]!;

    // In realized telemetry mode, keep future unstarted phases in the tree without polluting realized CPM critical path.
    if (useRealized && futureUnstartedIds.has(pId) && pTels.length === 0) {
      segIdsByPhase.set(phase, []);
      continue;
    }

    if (pSteps.length > 0) {
      const phaseLeafIds: string[] = [];
      for (const st of pSteps) {
        const sId = `step:${st.key}`;
        phaseLeafIds.push(sId);
        const sTels = telByStep.get(st.key) ?? [];
        const agg = aggregateTelemetryCoverage(sTels);
        const stState: ProgressNodeState =
          entry.state === "paused" && entry.pausedStepKey === st.key ? "blocked" : st.state;
        segments.push({
          id: sId,
          title: st.key,
          state: stState,
          predecessors: prevPhaseTerminalIds,
          ...(useRealized
            ? {
                rounds: agg.rounds,
                turns: agg.turns,
                toolCalls: agg.calls,
                coverage: agg.hasTelemetry ? agg.coverage : "exact",
              }
            : { steps: 1 }),
        });
      }
      // Also attach any phase-level session telemetry not bound to a specific step.
      const unboundTels = pTels.filter((t) => t.stepKey === undefined || !entry.steps.has(t.stepKey));
      if (unboundTels.length > 0 && useRealized) {
        const agg = aggregateTelemetryCoverage(unboundTels);
        segments.push({
          id: pId,
          title: phase,
          state: pState,
          predecessors: prevPhaseTerminalIds,
          rounds: agg.rounds,
          turns: agg.turns,
          toolCalls: agg.calls,
          coverage: agg.hasTelemetry ? agg.coverage : "exact",
        });
        phaseLeafIds.push(pId);
      }
      segIdsByPhase.set(phase, phaseLeafIds);
      prevPhaseTerminalIds = phaseLeafIds;
    } else if (pTels.length > 1 && useRealized) {
      // Multiple parallel sessions directly inside this phase.
      const phaseLeafIds: string[] = [];
      for (const tel of pTels) {
        const sId = `session:${tel.id}`;
        phaseLeafIds.push(sId);
        const agg = aggregateTelemetryCoverage([tel]);
        segments.push({
          id: sId,
          title: `${phase} (${tel.id})`,
          state: tel.activeTurn ? "active" : pState,
          predecessors: prevPhaseTerminalIds,
          rounds: agg.rounds,
          turns: agg.turns,
          toolCalls: agg.calls,
          coverage: agg.hasTelemetry ? agg.coverage : "exact",
        });
      }
      segIdsByPhase.set(phase, phaseLeafIds);
      prevPhaseTerminalIds = phaseLeafIds;
    } else {
      const agg = aggregateTelemetryCoverage(pTels);
      segments.push({
        id: pId,
        title: phase,
        state: pState,
        predecessors: prevPhaseTerminalIds,
        ...(useRealized
          ? {
              rounds: agg.rounds,
              turns: agg.turns,
              toolCalls: agg.calls,
              coverage: agg.hasTelemetry ? agg.coverage : "exact",
            }
          : { steps: 1 }),
      });
      segIdsByPhase.set(phase, [pId]);
      prevPhaseTerminalIds = [pId];
    }
  }

  const cpm = computeKimiCpm(segments, useRealized ? {} : { preferredUnit: "steps" });

  // Build hierarchical ProgressNode tree (Level 1 = phases, Level 2 = steps/sessions).
  const rawTree: ProgressNode[] = [];
  let donePhases = 0;

  for (let i = 0; i < phaseOrder.length; i += 1) {
    const phase = phaseOrder[i]!;
    const pId = segIdByPhase.get(phase)!;
    const pSteps = stepsByPhase.get(phase) ?? [];
    const pTels = telsByPhase.get(phase) ?? [];
    const pState = computedPhaseStates[i]!;
    if (pState === "done") donePhases += 1;

    const pAgg = aggregateTelemetryCoverage(pTels);
    const pRounds = cpm.unit === "turns" ? pAgg.turns : pAgg.rounds;
    const pActiveTool = pState === "active" ? activeToolFromTelemetry(pTels) : undefined;
    const phaseLeafIds = segIdsByPhase.get(phase) ?? [];
    const phaseCritical = phaseLeafIds.some((id) => cpm.criticalSet.has(id));
    const pEstCalls = history?.phaseCalls.get(phase);
    const pEstRounds = history?.phaseRounds.get(phase);

    const children: ProgressNode[] = [];
    for (const st of pSteps) {
      const sId = `step:${st.key}`;
      const sTels = telByStep.get(st.key) ?? [];
      const sAgg = aggregateTelemetryCoverage(sTels);
      const sRounds = cpm.unit === "turns" ? sAgg.turns : sAgg.rounds;
      const stState: ProgressNodeState =
        entry.state === "paused" && entry.pausedStepKey === st.key ? "blocked" : st.state;
      const sActiveTool = stState === "active" ? activeToolFromTelemetry(sTels) : undefined;
      children.push({
        id: st.key,
        title: st.key,
        state: stState,
        ...(cpm.criticalSet.has(sId) ? { critical: true } : {}),
        ...(sRounds > 0 ? { rounds: sRounds } : {}),
        ...(sAgg.calls > 0 ? { toolCalls: sAgg.calls } : {}),
        ...(sActiveTool !== undefined ? { activeTool: sActiveTool } : {}),
      });
    }

    rawTree.push({
      id: pId,
      title: phase,
      state: pState,
      ...(phaseCritical ? { critical: true } : {}),
      ...(pRounds > 0 ? { rounds: pRounds } : {}),
      ...(pAgg.calls > 0 ? { toolCalls: pAgg.calls } : {}),
      ...(pEstCalls !== undefined ? { estimatedCalls: pEstCalls } : {}),
      ...(pEstRounds !== undefined ? { estimatedRounds: pEstRounds } : {}),
      ...(pEstCalls !== undefined || pEstRounds !== undefined
        ? { estimateSource: "history" as const }
        : {}),
      ...(children.length === 0 && pActiveTool !== undefined ? { activeTool: pActiveTool } : {}),
      ...(children.length > 0 ? { children } : {}),
    });
  }

  let bottleneck: ProgressBottleneck | undefined = cpm.bottlenecks.find(
    (b) => !futureUnstartedIds.has(b.id),
  );
  if (bottleneck === undefined && (entry.state === "paused" || waitingRequestId !== undefined) && currentPhase) {
    bottleneck = { id: `phase:${phaseSlug(currentPhase)}`, title: currentPhase };
  }

  return {
    unit: cpm.unit,
    criticalSteps: cpm.criticalSteps,
    totalWork: cpm.totalWork,
    parallelism: cpm.parallelism,
    ...(runTelSummary.calls > 0 ? { toolCalls: runTelSummary.calls } : {}),
    ...(history?.runCalls !== undefined ? { estimatedCalls: history.runCalls } : {}),
    ...(history?.runRounds !== undefined ? { estimatedRounds: history.runRounds } : {}),
    ...(history?.runCalls !== undefined || history?.runRounds !== undefined
      ? { estimateSource: "history" as const }
      : {}),
    ...(entry.declaredPhases.length > 0 ? { done: donePhases, total: entry.declaredPhases.length } : {}),
    ...(bottleneck !== undefined ? { bottleneck } : {}),
    tree: boundProgressTree(rawTree, { mode: "owner" }),
  };
}

function foldPstackRuns(
  at: ReadSnapshot,
  sessionToRunIndex: Map<string, string>,
  filterKeys?: ReadonlySet<string>,
): PstackRunRow[] {
  const records = readRecordsAt(at.journal, RUN_QUERY_TYPES, at.seq);
  if (records.length === 0) return [];

  const pstackWorkflows = new Map<string, string>(); // workflowId -> builtin name
  const runs = new Map<string, MutableRun>();
  const boundPrByRun = new Map<string, PstackPrLink>();
  const openRequestsByRun = new Map<string, Set<string>>();
  const requestRunOwner = new Map<string, string>();
  const sessionKeyToRun = new Map<string, { runId: string; canonicalKey: string }>();

  const ensureRun = (runId: string, timestamp: number): MutableRun => {
    let entry = runs.get(runId);
    if (!entry) {
      entry = {
        run: runId,
        state: "running",
        declaredPhases: [],
        enteredPhases: [],
        completedPhases: new Set(),
        activePhases: new Map(),
        stepPhaseMap: new Map(),
        steps: new Map(),
        sessions: new Map(),
        stepRequests: new Map(),
        requestedAt: timestamp,
        updatedAt: timestamp,
      };
      runs.set(runId, entry);
    }
    if (timestamp > entry.updatedAt) entry.updatedAt = timestamp;
    return entry;
  };

  for (const rec of records) {
    const data = asRecord(rec.data);
    if (!data) continue;
    const recAt = Number(rec.at);

    if (rec.type === "workflow.registered") {
      const wfId = asString(data.workflow);
      const builtin = asRecord(data.builtin);
      const wfName = asString(data.name);
      if (wfId && builtin?.plugin === "pstack" && typeof builtin.name === "string") {
        pstackWorkflows.set(wfId, normalizePlaybookName(builtin.name));
      } else if (wfId && wfName?.startsWith("pstack-")) {
        pstackWorkflows.set(wfId, normalizePlaybookName(wfName.slice("pstack-".length)));
      }
      continue;
    }

    if (rec.type === "pstack.pr.bound") {
      const bound = extractPrBound(data);
      if (bound) {
        boundPrByRun.set(bound.run, bound.pr);
        const entry = runs.get(bound.run);
        if (entry) {
          entry.pr = bound.pr;
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
      }
      continue;
    }

    if (rec.type === "request.created") {
      const reqId = asString(data.id);
      const runId = runIdFromAddress(data.from);
      if (reqId && runId) {
        requestRunOwner.set(reqId, runId);
        let set = openRequestsByRun.get(runId);
        if (!set) {
          set = new Set();
          openRequestsByRun.set(runId, set);
        }
        set.add(reqId);
      }
      continue;
    }

    if (
      rec.type === "request.answered" ||
      rec.type === "request.cancelled" ||
      rec.type === "request.expired"
    ) {
      const reqId = asString(data.id);
      if (reqId) {
        const runId = requestRunOwner.get(reqId);
        if (runId) openRequestsByRun.get(runId)?.delete(reqId);
      }
      continue;
    }

    if (rec.type === "session.started") {
      const sRef = asString(data.session);
      const sId = asString(data.id);
      const runId = asString(data.run);
      const canonicalKey = sId ?? sRef;
      if (runId && canonicalKey) {
        const entry = runs.get(runId);
        if (entry) {
          const activePhase =
            entry.activePhases.size > 0 ? [...entry.activePhases.values()].at(-1) : entry.lastPhase;
          // Bind to a matching active step if one referenced this session id or ref.
          let matchedStepKey: string | undefined;
          for (const st of entry.steps.values()) {
            if (st.sessionId === sId || st.sessionId === sRef) {
              matchedStepKey = st.key;
              break;
            }
          }
          ensureSessionTelemetry(entry, canonicalKey, {
            ...(matchedStepKey === undefined ? {} : { stepKey: matchedStepKey }),
            ...(activePhase === undefined ? {} : { phase: activePhase }),
          });
          if (sRef) {
            sessionKeyToRun.set(sRef, { runId, canonicalKey });
            sessionToRunIndex.set(sRef, runId);
          }
          if (sId) {
            sessionKeyToRun.set(sId, { runId, canonicalKey });
            sessionToRunIndex.set(sId, runId);
          }
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
      }
      continue;
    }

    if (rec.type === "session.turn-started" || rec.type === "session.turn-ended") {
      const sRef = asString(data.session);
      const mapped = sRef ? sessionKeyToRun.get(sRef) : undefined;
      if (mapped) {
        const entry = runs.get(mapped.runId);
        if (entry) {
          const tel = ensureSessionTelemetry(entry, mapped.canonicalKey);
          const turnNum = asPositiveInt(data.turn);
          if (turnNum !== undefined) tel.turns.add(turnNum);
          tel.activeTurn = rec.type === "session.turn-started";
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
      }
      continue;
    }

    if (rec.type === "session.tool.delta") {
      const sRef = asString(data.session);
      const mapped = sRef ? sessionKeyToRun.get(sRef) : undefined;
      if (mapped) {
        const entry = runs.get(mapped.runId);
        if (entry) {
          const tel = ensureSessionTelemetry(entry, mapped.canonicalKey);
          const turnNum = asPositiveInt(data.turn);
          if (turnNum !== undefined) tel.turns.add(turnNum);
          const cov = asString(data.coverage);
          if (cov === "full") tel.hasExact = true;
          else if (cov === "turn-only" || cov === "partial") tel.hasTurnFallback = true;
          else if (cov === "none") tel.hasLowerBound = true;

          if (Array.isArray(data.rounds)) {
            for (const r of data.rounds) {
              const rId = asString(asRecord(r)?.roundId);
              if (rId) tel.rounds.add(rId);
            }
          }
          if (Array.isArray(data.entries)) {
            for (const e of data.entries) {
              const recObj = asRecord(e);
              const callId = asString(recObj?.callId);
              const tool = asString(recObj?.tool);
              const status = asString(recObj?.status) ?? "done";
              const started = typeof recObj?.started === "number" ? recObj.started : recAt;
              const ended = typeof recObj?.ended === "number" ? recObj.ended : undefined;
              if (callId && tool) {
                tel.calls.set(callId, {
                  tool,
                  status,
                  started,
                  ...(ended === undefined ? {} : { ended }),
                });
              }
            }
          }
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
      }
      continue;
    }

    const runId = asString(data.run);
    if (!runId) continue;

    switch (rec.type) {
      case "workflow.run.requested":
      case "workflow.run.started": {
        const entry = ensureRun(runId, recAt);
        if (rec.type === "workflow.run.requested" || entry.requestedAt === 0) {
          entry.requestedAt = recAt;
        }
        const wfId = asString(data.workflow);
        if (wfId) entry.workflow = wfId;
        const file = asString(data.file);
        if (file) entry.file = file;
        const label = asString(data.label);
        if (label) entry.label = label;
        const directory = asString(data.directory);
        if (directory) entry.directory = directory;
        if (Array.isArray(data.phases)) {
          const titles = data.phases
            .map((p) => asString(asRecord(p)?.title))
            .filter((t): t is string => t !== undefined);
          if (titles.length > 0) entry.declaredPhases = titles;
        }
        if (entry.state !== "finished") {
          entry.state = "running";
        }
        break;
      }
      case "workflow.phase.entered": {
        const entry = runs.get(runId);
        const branch = typeof data.branch === "string" ? data.branch : "";
        const phase = asString(data.phase);
        if (entry && phase) {
          const prevOnBranch = entry.activePhases.get(branch);
          if (prevOnBranch && prevOnBranch !== phase) {
            entry.completedPhases.add(prevOnBranch);
          }
          entry.activePhases.set(branch, phase);
          if (!entry.enteredPhases.includes(phase)) entry.enteredPhases.push(phase);
          entry.lastPhase = phase;
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
        break;
      }
      case "workflow.phase.left": {
        const entry = runs.get(runId);
        const branch = typeof data.branch === "string" ? data.branch : "";
        if (entry) {
          const leftPhase = entry.activePhases.get(branch);
          if (leftPhase) entry.completedPhases.add(leftPhase);
          entry.activePhases.delete(branch);
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
        break;
      }
      case "workflow.step.phase": {
        const entry = runs.get(runId);
        const stepKey = asString(data.key);
        const phase = asString(data.phase);
        if (entry && stepKey && phase) {
          entry.stepPhaseMap.set(stepKey, phase);
          if (!entry.enteredPhases.includes(phase)) entry.enteredPhases.push(phase);
          const existingStep = entry.steps.get(stepKey);
          if (existingStep) existingStep.phase = phase;
        }
        break;
      }
      case "workflow.step.started": {
        const entry = runs.get(runId);
        const stepKey = asString(data.key);
        const branch = typeof data.branch === "string" ? data.branch : undefined;
        if (entry && stepKey) {
          const reqId = requestIdFromStepWait(data.wait, data.resource);
          const sessId = sessionRefFromStep(data.wait, data.resource);
          if (reqId) {
            entry.stepRequests.set(stepKey, reqId);
          }
          const phase =
            entry.stepPhaseMap.get(stepKey) ??
            (branch !== undefined ? entry.activePhases.get(branch) : undefined) ??
            (entry.activePhases.size > 0 ? [...entry.activePhases.values()].at(-1) : entry.lastPhase);
          entry.steps.set(stepKey, {
            key: stepKey,
            ...(phase === undefined ? {} : { phase }),
            ...(branch === undefined ? {} : { branch }),
            state: reqId !== undefined ? "waiting" : "active",
            ...(sessId === undefined ? {} : { sessionId: sessId }),
            ...(reqId === undefined ? {} : { waitingRequestId: reqId }),
            startedAt: recAt,
          });
          if (sessId) {
            const canonicalKey = sessionKeyToRun.get(sessId)?.canonicalKey ?? sessId;
            ensureSessionTelemetry(entry, canonicalKey, {
              stepKey,
              ...(phase === undefined ? {} : { phase }),
            });
            sessionKeyToRun.set(sessId, { runId, canonicalKey });
            sessionToRunIndex.set(sessId, runId);
          }
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
        break;
      }
      case "workflow.step.settled": {
        const entry = runs.get(runId);
        const stepKey = asString(data.key);
        if (entry && stepKey) {
          entry.stepRequests.delete(stepKey);
          const existingStep = entry.steps.get(stepKey);
          const outcomeStatus = asString(asRecord(data.outcome)?.status);
          const nextState: ProgressNodeState =
            outcomeStatus === "failed"
              ? "failed"
              : outcomeStatus === "cancelled" || outcomeStatus === "skipped"
                ? "skipped"
                : "done";
          if (existingStep) {
            existingStep.state = nextState;
            delete existingStep.waitingRequestId;
          } else {
            const phase = entry.stepPhaseMap.get(stepKey) ?? entry.lastPhase;
            entry.steps.set(stepKey, {
              key: stepKey,
              ...(phase === undefined ? {} : { phase }),
              state: nextState,
              startedAt: recAt,
            });
          }
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
        break;
      }
      case "workflow.step.stopped": {
        const entry = runs.get(runId);
        if (entry && Array.isArray(data.prefixes)) {
          for (const prefix of data.prefixes) {
            if (typeof prefix !== "string") continue;
            for (const stepKey of [...entry.stepRequests.keys()]) {
              if (stepKey === prefix || stepKey.startsWith(`${prefix}.`)) {
                entry.stepRequests.delete(stepKey);
              }
            }
            for (const [stepKey, step] of entry.steps) {
              if (
                (stepKey === prefix || stepKey.startsWith(`${prefix}.`)) &&
                (step.state === "active" || step.state === "waiting")
              ) {
                step.state = "skipped";
              }
            }
          }
        }
        break;
      }
      case "workflow.run.paused": {
        const entry = ensureRun(runId, recAt);
        entry.state = "paused";
        const reason = asString(data.reason);
        if (reason) entry.pauseReason = reason;
        const key = asString(data.key);
        if (key) entry.pausedStepKey = key;
        break;
      }
      case "workflow.run.pause-requested": {
        const entry = ensureRun(runId, recAt);
        if (entry.state === "running") {
          entry.state = "paused";
          if (data.kind === "deadline") {
            entry.pauseReason = "Deadline reached";
          }
        }
        break;
      }
      case "workflow.run.continued": {
        const entry = runs.get(runId);
        if (entry && entry.state !== "finished") {
          entry.state = "running";
          delete entry.pauseReason;
          if (recAt > entry.updatedAt) entry.updatedAt = recAt;
        }
        break;
      }
      case "workflow.run.finished": {
        const entry = ensureRun(runId, recAt);
        entry.state = "finished";
        entry.activePhases.clear();
        entry.stepRequests.clear();
        const outcome = asRecord(data.outcome);
        const status = asString(outcome?.status);
        if (
          status === "done" ||
          status === "failed" ||
          status === "cancelled" ||
          status === "superseded"
        ) {
          entry.outcomeStatus = status;
        }
        if (status === "failed") {
          const errMsg = asString(asRecord(outcome?.error)?.message);
          if (errMsg) entry.pauseReason = errMsg;
        }
        break;
      }
      case "workflow.run.superseded": {
        const entry = ensureRun(runId, recAt);
        entry.state = "finished";
        entry.outcomeStatus = "superseded";
        entry.activePhases.clear();
        entry.stepRequests.clear();
        break;
      }
    }
  }

  // Also include runs that only appear via `pstack.pr.bound` provenance records
  for (const [runId, pr] of boundPrByRun) {
    if (!runs.has(runId)) {
      const boundRec = records.find(
        (r) => r.type === "pstack.pr.bound" && asString(asRecord(r.data)?.run) === runId,
      );
      const ts = boundRec ? Number(boundRec.at) : at.at;
      runs.set(runId, {
        run: runId,
        state: "finished",
        outcomeStatus: "done",
        declaredPhases: [],
        enteredPhases: [],
        completedPhases: new Set(),
        activePhases: new Map(),
        stepPhaseMap: new Map(),
        steps: new Map(),
        sessions: new Map(),
        stepRequests: new Map(),
        pr,
        requestedAt: ts,
        updatedAt: ts,
      });
    } else {
      const existing = runs.get(runId)!;
      if (!existing.pr) existing.pr = pr;
    }
  }

  const historyByKey = collectPstackHistory(runs, pstackWorkflows);

  const out: PstackRunRow[] = [];
  for (const entry of runs.values()) {
    if (filterKeys && !filterKeys.has(entry.run)) continue;

    const registeredPlaybook = entry.workflow ? pstackWorkflows.get(entry.workflow) : undefined;
    const filePlaybook = playbookFromFile(entry.file);
    const hasPrBinding = boundPrByRun.has(entry.run);
    const isPstack = registeredPlaybook !== undefined || filePlaybook !== undefined || hasPrBinding;
    if (!isPstack) continue;

    const playbook = registeredPlaybook ?? filePlaybook;
    const stage = stageOf(playbook);
    const currentPhase =
      entry.activePhases.size > 0
        ? [...entry.activePhases.values()].at(-1)
        : entry.lastPhase;
    const phaseIdx =
      currentPhase && entry.declaredPhases.length > 0
        ? entry.declaredPhases.indexOf(currentPhase)
        : -1;
    const stepReq = entry.stepRequests.size > 0 ? [...entry.stepRequests.values()].at(-1) : undefined;
    const openReqSet = openRequestsByRun.get(entry.run);
    const openReq =
      entry.state !== "finished" && openReqSet && openReqSet.size > 0
        ? [...openReqSet].at(-1)
        : undefined;
    const waitingRequestId = entry.state === "finished" ? undefined : (stepReq ?? openReq);

    const rawLabel = entry.label?.replace(/^\/entry\s*·\s*/, "").trim();
    const label = rawLabel || (playbook ? `pstack/${playbook}` : entry.run);
    const histKey = resolvePstackHistKey(entry, pstackWorkflows);
    const history = computePstackHistoricalMedians(historyByKey, histKey, entry.run);
    const progress = buildPstackRunProgress(entry, stage, label, currentPhase, waitingRequestId, history);

    out.push({
      run: entry.run,
      ...(entry.workflow === undefined ? {} : { workflow: entry.workflow }),
      ...(playbook === undefined ? {} : { playbook }),
      stage,
      label,
      ...(entry.directory === undefined ? {} : { directory: entry.directory }),
      state: entry.state,
      ...(entry.outcomeStatus === undefined ? {} : { outcomeStatus: entry.outcomeStatus }),
      ...(entry.pauseReason === undefined ? {} : { pauseReason: entry.pauseReason }),
      ...(currentPhase === undefined ? {} : { currentPhase }),
      ...(phaseIdx >= 0 ? { phaseIndex: phaseIdx + 1 } : {}),
      ...(entry.declaredPhases.length > 0 ? { phaseTotal: entry.declaredPhases.length } : {}),
      ...(waitingRequestId === undefined ? {} : { waitingRequestId }),
      ...(entry.pr === undefined ? {} : { pr: entry.pr }),
      progress,
      requestedAt: entry.requestedAt,
      updatedAt: entry.updatedAt,
    });
  }

  out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

// ---------------------------------------------------------------------------
// `pstack.benny` Folding
// ---------------------------------------------------------------------------

interface MutableBennyReport {
  id: string;
  reportedAt: number;
  updatedAt: number;
  repoHost: string;
  repoPath: string;
  base: string;
  from?: string;
  source?: string;
  reportText: string;
  status: BennyReportStatus;
  verdict?: "bug" | "performance" | "other";
  owner?: string;
  summary?: string;
  tracker?: { readonly id: string; readonly url: string };
  triageRun?: string;
  reproduceRun?: string;
  pr?: { readonly host: string; readonly path: string; readonly number: number };
}

interface BennyWorkflowRunState {
  run: string;
  kind: "triage" | "reproduce";
  state: "running" | "paused" | "finished";
  outcomeStatus?: string;
  result?: Record<string, unknown>;
  root?: string;
  cause?: string;
  triggerRecordId?: string;
  triggerReportText?: string;
  triggerSource?: string;
  triggerRepoHost?: string;
  triggerRepoPath?: string;
  updatedAt: number;
}

function bennyRunKind(
  wfId: string | undefined,
  file: string | undefined,
  registeredBenny: ReadonlyMap<string, "triage" | "reproduce">,
): "triage" | "reproduce" | undefined {
  if (wfId) {
    const kind = registeredBenny.get(wfId);
    if (kind) return kind;
    if (wfId === "pstack-benny-triage" || wfId === "benny-triage") return "triage";
    if (wfId === "pstack-benny-reproduce" || wfId === "benny-reproduce") return "reproduce";
  }
  if (file) {
    const normalized = file.replaceAll("\\", "/");
    if (normalized.endsWith("/benny-triage.ts") || normalized === "benny-triage.ts") return "triage";
    if (normalized.endsWith("/benny-reproduce.ts") || normalized === "benny-reproduce.ts") return "reproduce";
  }
  return undefined;
}

function foldBennyReports(
  at: ReadSnapshot,
  runToReportIndex: Map<string, string>,
  filterKeys?: ReadonlySet<string>,
): PstackBennyRow[] {
  const records = readRecordsAt(at.journal, BENNY_QUERY_TYPES, at.seq);
  if (records.length === 0) return [];

  const registeredBenny = new Map<string, "triage" | "reproduce">();
  const reports = new Map<string, MutableBennyReport>();
  const triagedRecordToReport = new Map<string, string>();
  const bennyRuns = new Map<string, BennyWorkflowRunState>();
  const prByRun = new Map<string, { host: string; path: string; number: number }>();

  const matchReport = (hint: {
    id?: string;
    root?: string;
    cause?: string;
    reportText?: string;
    source?: string;
    repoHost?: string;
    repoPath?: string;
  }): MutableBennyReport | undefined => {
    if (hint.id && reports.has(hint.id)) return reports.get(hint.id);
    if (hint.cause && reports.has(hint.cause)) return reports.get(hint.cause);
    if (hint.cause && triagedRecordToReport.has(hint.cause)) {
      const repId = triagedRecordToReport.get(hint.cause)!;
      if (reports.has(repId)) return reports.get(repId);
    }
    if (hint.root && reports.has(hint.root)) return reports.get(hint.root);
    if (hint.id && triagedRecordToReport.has(hint.id)) {
      const repId = triagedRecordToReport.get(hint.id)!;
      if (reports.has(repId)) return reports.get(repId);
    }
    if (hint.reportText) {
      let best: MutableBennyReport | undefined;
      for (const candidate of reports.values()) {
        if (candidate.reportText !== hint.reportText) continue;
        if (hint.repoHost && candidate.repoHost !== hint.repoHost) continue;
        if (hint.repoPath && candidate.repoPath !== hint.repoPath) continue;
        if (hint.source && candidate.source && candidate.source !== hint.source) continue;
        best = candidate;
      }
      return best;
    }
    return undefined;
  };

  for (const rec of records) {
    const data = asRecord(rec.data);
    if (!data) continue;
    const recAt = Number(rec.at);

    if (rec.type === "workflow.registered") {
      const wfId = asString(data.workflow);
      const builtin = asRecord(data.builtin);
      const name = asString(data.name);
      if (wfId) {
        if (builtin?.plugin === "pstack" && builtin.name === "benny-triage") {
          registeredBenny.set(wfId, "triage");
        } else if (builtin?.plugin === "pstack" && builtin.name === "benny-reproduce") {
          registeredBenny.set(wfId, "reproduce");
        } else if (name === "pstack-benny-triage") {
          registeredBenny.set(wfId, "triage");
        } else if (name === "pstack-benny-reproduce") {
          registeredBenny.set(wfId, "reproduce");
        }
      }
      continue;
    }

    if (rec.type === "benny.reported") {
      const reportText = asString(data.report);
      const repo = asRecord(data.repo);
      const repoHost = asString(repo?.host) ?? "";
      const repoPath = asString(repo?.path) ?? "";
      const base = asString(data.base) ?? "main";
      if (!reportText) continue;
      reports.set(rec.id, {
        id: rec.id,
        reportedAt: recAt,
        updatedAt: recAt,
        repoHost,
        repoPath,
        base,
        ...(asString(data.from) === undefined ? {} : { from: asString(data.from) }),
        ...(asString(data.source) === undefined ? {} : { source: asString(data.source) }),
        reportText,
        status: "reported",
      });
      continue;
    }

    if (rec.type === "wf.pstack-benny-triage.triaged") {
      const repo = asRecord(data.repo);
      const matched = matchReport({
        root: rec.root,
        cause: rec.cause ?? undefined,
        reportText: asString(data.report),
        source: asString(data.source),
        repoHost: asString(repo?.host),
        repoPath: asString(repo?.path),
      });
      if (matched) {
        triagedRecordToReport.set(rec.id, matched.id);
        const v = asString(data.verdict);
        if (v === "bug" || v === "performance" || v === "other") matched.verdict = v;
        const owner = asString(data.owner);
        if (owner) matched.owner = owner;
        const summary = asString(data.summary);
        if (summary) matched.summary = summary;
        const tracker = asRecord(data.tracker);
        const trackerId = asString(tracker?.id);
        const trackerUrl = asString(tracker?.url);
        if (trackerId && trackerUrl) matched.tracker = { id: trackerId, url: trackerUrl };
        if (matched.status === "reported" || matched.status === "triaging") {
          matched.status = "triaged";
        }
        if (recAt > matched.updatedAt) matched.updatedAt = recAt;
      }
      continue;
    }

    if (rec.type === "pstack.pr.bound") {
      const bound = extractPrBound(data);
      if (bound) {
        prByRun.set(bound.run, {
          host: bound.pr.host,
          path: bound.pr.path,
          number: bound.pr.number,
        });
      }
      continue;
    }

    const runId = asString(data.run);
    if (!runId) continue;

    if (rec.type === "workflow.run.requested" || rec.type === "workflow.run.started") {
      const kind = bennyRunKind(asString(data.workflow), asString(data.file), registeredBenny);
      if (!kind) continue;
      const args = asRecord(data.args);
      const triggerData = asRecord(args?.data) ?? args;
      const triggerRepo = asRecord(triggerData?.repo);
      const existing = bennyRuns.get(runId);
      bennyRuns.set(runId, {
        run: runId,
        kind,
        state: existing?.state ?? "running",
        ...(existing?.outcomeStatus === undefined ? {} : { outcomeStatus: existing.outcomeStatus }),
        ...(existing?.result === undefined ? {} : { result: existing.result }),
        root: existing?.root ?? rec.root,
        cause: existing?.cause ?? (rec.cause ?? undefined),
        triggerRecordId: existing?.triggerRecordId ?? asString(args?.id),
        triggerReportText: existing?.triggerReportText ?? asString(triggerData?.report),
        triggerSource: existing?.triggerSource ?? asString(triggerData?.source),
        triggerRepoHost: existing?.triggerRepoHost ?? asString(triggerRepo?.host),
        triggerRepoPath: existing?.triggerRepoPath ?? asString(triggerRepo?.path),
        updatedAt: Math.max(existing?.updatedAt ?? 0, recAt),
      });
      continue;
    }

    if (rec.type === "workflow.run.paused") {
      const existing = bennyRuns.get(runId);
      if (existing) {
        existing.state = "paused";
        existing.updatedAt = Math.max(existing.updatedAt, recAt);
      }
      continue;
    }

    if (rec.type === "workflow.run.finished") {
      const existing = bennyRuns.get(runId);
      if (existing) {
        existing.state = "finished";
        existing.updatedAt = Math.max(existing.updatedAt, recAt);
        const outcome = asRecord(data.outcome);
        const status = asString(outcome?.status);
        if (status) existing.outcomeStatus = status;
        const result = asRecord(outcome?.result);
        if (result) existing.result = result;
      }
      continue;
    }

    if (rec.type === "workflow.run.superseded") {
      const existing = bennyRuns.get(runId);
      if (existing) {
        existing.state = "finished";
        existing.outcomeStatus = "superseded";
        existing.updatedAt = Math.max(existing.updatedAt, recAt);
      }
    }
  }

  // Join Benny workflow runs onto their corresponding reports
  for (const bRun of bennyRuns.values()) {
    const matched = matchReport({
      id: bRun.triggerRecordId,
      root: bRun.root,
      cause: bRun.cause,
      reportText: bRun.triggerReportText,
      source: bRun.triggerSource,
      repoHost: bRun.triggerRepoHost,
      repoPath: bRun.triggerRepoPath,
    });
    if (!matched) continue;

    runToReportIndex.set(bRun.run, matched.id);
    if (bRun.updatedAt > matched.updatedAt) matched.updatedAt = bRun.updatedAt;

    if (bRun.kind === "triage") {
      matched.triageRun = bRun.run;
      if (bRun.state === "running" || bRun.state === "paused") {
        if (matched.status === "reported") matched.status = "triaging";
      } else if (bRun.outcomeStatus === "failed") {
        matched.status = "failed";
      } else if (bRun.outcomeStatus === "done" && bRun.result) {
        const v = asString(bRun.result.verdict);
        if (v === "bug" || v === "performance" || v === "other") matched.verdict = v;
        const owner = asString(bRun.result.owner);
        if (owner) matched.owner = owner;
        const summary = asString(bRun.result.summary);
        if (summary) matched.summary = summary;
        const tracker = asRecord(bRun.result.tracker);
        const trackerId = asString(tracker?.id);
        const trackerUrl = asString(tracker?.url);
        if (trackerId && trackerUrl) matched.tracker = { id: trackerId, url: trackerUrl };
        if (matched.status === "reported" || matched.status === "triaging") {
          matched.status = "triaged";
        }
      }
    } else if (bRun.kind === "reproduce") {
      matched.reproduceRun = bRun.run;
      const boundPr = prByRun.get(bRun.run);
      if (boundPr) matched.pr = boundPr;
      if (bRun.state === "running" || bRun.state === "paused") {
        matched.status = "reproducing";
      } else if (bRun.outcomeStatus === "failed") {
        matched.status = "failed";
      } else if (bRun.outcomeStatus === "done" && bRun.result) {
        const resStatus = asString(bRun.result.status);
        if (
          resStatus === "verified" ||
          resStatus === "unverified" ||
          resStatus === "not-reproduced" ||
          resStatus === "blocked" ||
          resStatus === "existing-fix"
        ) {
          matched.status = resStatus;
        }
        const prNum = asPositiveInt(asRecord(bRun.result.pr)?.number);
        if (!matched.pr && prNum && matched.repoHost && matched.repoPath) {
          matched.pr = { host: matched.repoHost, path: matched.repoPath, number: prNum };
        }
      }
    }
  }

  const out: PstackBennyRow[] = [];
  for (const report of reports.values()) {
    if (filterKeys && !filterKeys.has(report.id)) continue;
    out.push({
      id: report.id,
      reportedAt: report.reportedAt,
      updatedAt: report.updatedAt,
      repoHost: report.repoHost,
      repoPath: report.repoPath,
      base: report.base,
      ...(report.from === undefined ? {} : { from: report.from }),
      ...(report.source === undefined ? {} : { source: report.source }),
      reportText: report.reportText,
      status: report.status,
      ...(report.verdict === undefined ? {} : { verdict: report.verdict }),
      ...(report.owner === undefined ? {} : { owner: report.owner }),
      ...(report.summary === undefined ? {} : { summary: report.summary }),
      ...(report.tracker === undefined ? {} : { tracker: report.tracker }),
      ...(report.triageRun === undefined ? {} : { triageRun: report.triageRun }),
      ...(report.reproduceRun === undefined ? {} : { reproduceRun: report.reproduceRun }),
      ...(report.pr === undefined ? {} : { pr: report.pr }),
    });
  }

  out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

// ---------------------------------------------------------------------------
// Surface Factory & UI Module Manifest
// ---------------------------------------------------------------------------

/** Build `pstack.runs`, `pstack.benny` sources, their glance slices, and the `pstack` UI module manifest. */
export function createPstackSurface(): PstackSurfaces {
  const bennyRunToReport = new Map<string, string>();
  const runSessionToRun = new Map<string, string>();

  const runsSource = defineSource<string, PstackRunRow, PstackRunSafeRow>({
    id: "pstack.runs",
    warmPartitions: ["default"],
    key: (row) => row.run,
    affected(commit: Commit): readonly Change<string>[] {
      const keys = new Set<string>();
      let needsReset = false;

      for (const rec of commit.records) {
        const data = asRecord(rec.data);
        if (rec.type === "workflow.registered") {
          const builtin = asRecord(data?.builtin);
          if (builtin?.plugin === "pstack" || asString(data?.name)?.startsWith("pstack-")) {
            needsReset = true;
          }
          continue;
        }
        if (
          rec.type === "pstack.pr.bound" ||
          rec.type.startsWith("workflow.run.") ||
          rec.type.startsWith("workflow.phase.") ||
          rec.type.startsWith("workflow.step.")
        ) {
          const runId = asString(data?.run);
          if (runId) {
            keys.add(runId);
          } else {
            needsReset = true;
          }
          continue;
        }
        if (rec.type === "request.created") {
          const runId = runIdFromAddress(data?.from);
          if (runId) keys.add(runId);
          continue;
        }
        if (rec.type === "session.started") {
          const runId = asString(data?.run);
          if (runId) {
            const sRef = asString(data?.session);
            const sId = asString(data?.id);
            if (sRef) runSessionToRun.set(sRef, runId);
            if (sId) runSessionToRun.set(sId, runId);
            keys.add(runId);
          }
          continue;
        }
        if (
          rec.type === "session.turn-started" ||
          rec.type === "session.turn-ended" ||
          rec.type === "session.tool.delta"
        ) {
          const sRef = asString(data?.session);
          const runId = sRef ? runSessionToRun.get(sRef) : undefined;
          if (runId) keys.add(runId);
        }
      }

      if (needsReset) return [{ kind: "reset", partition: "default" }];
      return keys.size > 0 ? [{ kind: "keys", keys: [...keys] }] : [];
    },
    snapshot(_partition, at) {
      const rows = foldPstackRuns(at, runSessionToRun);
      return { rows, rev: `pstack.runs:${String(at.seq)}:${String(rows.length)}`, observedAt: at.at };
    },
    lookup(keys, at) {
      const rows = keys.length > 0 ? foldPstackRuns(at, runSessionToRun, new Set(keys)) : [];
      return { rows, rev: `pstack.runs:${String(at.seq)}`, observedAt: at.at };
    },
    visible(auth: ReadContext, row: PstackRunRow): PstackRunSafeRow | null {
      if (!auth.isOwner && !auth.canCall("workflow.runs")) return null;
      if (auth.audience === "publicLine") {
        return {
          run: row.run,
          ...(row.workflow === undefined ? {} : { workflow: row.workflow }),
          ...(row.playbook === undefined ? {} : { playbook: row.playbook }),
          stage: row.stage,
          label: row.playbook ? `Pstack ${row.playbook}` : "Pstack run",
          state: row.state,
          ...(row.outcomeStatus === undefined ? {} : { outcomeStatus: row.outcomeStatus }),
          ...(row.currentPhase === undefined ? {} : { currentPhase: row.currentPhase }),
          ...(row.phaseIndex === undefined ? {} : { phaseIndex: row.phaseIndex }),
          ...(row.phaseTotal === undefined ? {} : { phaseTotal: row.phaseTotal }),
          ...(row.waitingRequestId === undefined ? {} : { waitingRequestId: row.waitingRequestId }),
          progress: redactProgressForAudience(row.progress, "publicLine"),
          requestedAt: row.requestedAt,
          updatedAt: row.updatedAt,
          redacted: true,
        };
      }
      if (auth.audience === "model") {
        return {
          ...row,
          progress: redactProgressForAudience(row.progress, "model"),
          redacted: false,
        };
      }
      return { ...row, redacted: false };
    },
    inScope(scope: ResolvedScope, row: PstackRunSafeRow): boolean {
      if (scope.kind === "run" && scope.run !== undefined) {
        return row.run === scope.run;
      }
      if (scope.kind === "project" && scope.rootPath !== undefined) {
        return matchesProjectRoot(scope.rootPath, row.directory);
      }
      return true;
    },
  });

  const bennySource = defineSource<string, PstackBennyRow, PstackBennySafeRow>({
    id: "pstack.benny",
    warmPartitions: ["default"],
    key: (row) => row.id,
    affected(commit: Commit): readonly Change<string>[] {
      const keys = new Set<string>();
      let needsReset = false;

      for (const rec of commit.records) {
        const data = asRecord(rec.data);
        if (rec.type === "benny.reported") {
          keys.add(rec.id);
          continue;
        }
        if (rec.type === "wf.pstack-benny-triage.triaged") {
          if (rec.cause) keys.add(rec.cause);
          else if (rec.root) keys.add(rec.root);
          else needsReset = true;
          continue;
        }
        if (rec.type.startsWith("workflow.run.")) {
          const runId = asString(data?.run);
          const args = asRecord(data?.args);
          const triggerId = asString(args?.id);
          const mappedReportId = runId ? bennyRunToReport.get(runId) : undefined;
          if (mappedReportId) {
            keys.add(mappedReportId);
          } else if (triggerId && args?.type === "benny.reported") {
            keys.add(triggerId);
            if (runId) bennyRunToReport.set(runId, triggerId);
          } else {
            needsReset = true;
          }
          continue;
        }
        if (rec.type === "pstack.pr.bound") {
          const runId = asString(data?.run);
          const mappedReportId = runId ? bennyRunToReport.get(runId) : undefined;
          if (mappedReportId) keys.add(mappedReportId);
        }
      }

      if (needsReset) return [{ kind: "reset", partition: "default" }];
      return keys.size > 0 ? [{ kind: "keys", keys: [...keys] }] : [];
    },
    snapshot(_partition, at) {
      const rows = foldBennyReports(at, bennyRunToReport);
      return { rows, rev: `pstack.benny:${String(at.seq)}:${String(rows.length)}`, observedAt: at.at };
    },
    lookup(keys, at) {
      const rows = keys.length > 0 ? foldBennyReports(at, bennyRunToReport, new Set(keys)) : [];
      return { rows, rev: `pstack.benny:${String(at.seq)}`, observedAt: at.at };
    },
    visible(auth: ReadContext, row: PstackBennyRow): PstackBennySafeRow | null {
      if (!auth.isOwner && !auth.canCall("benny.report") && !auth.canCall("pstack.roles")) {
        return null;
      }
      if (auth.audience === "publicLine") {
        return {
          id: row.id,
          reportedAt: row.reportedAt,
          updatedAt: row.updatedAt,
          repoHost: "",
          repoPath: "",
          base: "",
          status: row.status,
          ...(row.verdict === undefined ? {} : { verdict: row.verdict }),
          redacted: true,
        };
      }
      if (auth.audience === "model") {
        // Untrusted report text is strictly redacted from model prompts/context.
        return {
          id: row.id,
          reportedAt: row.reportedAt,
          updatedAt: row.updatedAt,
          repoHost: row.repoHost,
          repoPath: row.repoPath,
          base: row.base,
          status: row.status,
          ...(row.verdict === undefined ? {} : { verdict: row.verdict }),
          ...(row.owner === undefined ? {} : { owner: row.owner }),
          ...(row.tracker === undefined ? {} : { tracker: row.tracker }),
          ...(row.triageRun === undefined ? {} : { triageRun: row.triageRun }),
          ...(row.reproduceRun === undefined ? {} : { reproduceRun: row.reproduceRun }),
          ...(reportPrIfPresent(row.pr)),
          redacted: true,
        };
      }
      return { ...row, redacted: false };
    },
  });

  const runsSlice = defineSlice<PstackRunSafeRow>({
    id: "pstack.runs",
    source: runsSource,
    title: "Pstack runs",
    more: target.screen("pstack.studio"),
    scopeMode: "any",
    select: (row) => row.outcomeStatus !== "superseded",
    project(row): Item {
      const needsDecision =
        row.waitingRequestId !== undefined || row.state === "paused" || row.outcomeStatus === "failed";
      const severity: Severity = needsDecision
        ? "act"
        : row.state === "running"
          ? "info"
          : "quiet";
      const decisionKey =
        row.waitingRequestId !== undefined ? `request:${row.waitingRequestId}` : `run:${row.run}`;

      const measures: Measure[] = [
        row.currentPhase !== undefined
          ? {
              kind: "phase",
              name: row.currentPhase,
              ...(row.phaseIndex === undefined ? {} : { step: row.phaseIndex }),
              ...(row.phaseTotal === undefined ? {} : { total: row.phaseTotal }),
            }
          : { kind: "phase", name: row.stage },
        { kind: "time", at: row.updatedAt, meaning: "since" },
      ];

      const short = row.redacted
        ? needsDecision
          ? "Pstack · decision needed"
          : row.currentPhase
            ? `Pstack · ${row.currentPhase}`
            : `Pstack · ${row.stage}`
        : [
            row.playbook ?? row.stage,
            row.currentPhase,
            row.pr ? `#${String(row.pr.number)}` : undefined,
          ]
            .filter(Boolean)
            .join(" · ");

      const subtitle = row.redacted
        ? undefined
        : [
            row.stage,
            row.currentPhase ? `phase: ${row.currentPhase}` : undefined,
            row.pr ? `${row.pr.host}/${row.pr.path}#${String(row.pr.number)}` : undefined,
            row.pauseReason ? truncateLine(row.pauseReason, 80) : undefined,
          ]
            .filter(Boolean)
            .join(" · ") || undefined;

      const related =
        !row.redacted && row.pr !== undefined
          ? [{ kind: "pr" as const, repo: `${row.pr.host}/${row.pr.path}`, number: row.pr.number }]
          : undefined;

      return {
        id: `pstack.run/${row.run}`,
        subject: { kind: "run", id: row.run },
        decisionKey,
        severity,
        short,
        title: row.label,
        ...(subtitle === undefined ? {} : { subtitle }),
        origin: "system",
        measures,
        progress: row.progress,
        open: target.screen("pstack.studio", { run: row.run }),
        commands:
          row.state === "finished"
            ? ["workflow.inspect"]
            : row.waitingRequestId !== undefined
              ? ["request.answer", "workflow.stop"]
              : ["workflow.stop"],
        ...(related === undefined ? {} : { related }),
        run: row.run,
        sortAt: row.updatedAt,
      };
    },
  });

  const bennySlice = defineSlice<PstackBennySafeRow>({
    id: "pstack.benny",
    source: bennySource,
    title: "Benny reports",
    more: target.screen("pstack.studio", { view: "benny" }),
    scopeMode: "any",
    project(row): Item {
      const severity: Severity =
        row.status === "blocked" || row.status === "failed"
          ? "act"
          : row.status === "reported" ||
              row.status === "triaging" ||
              row.status === "reproducing" ||
              row.verdict === "bug"
            ? "notice"
            : "info";

      const repoLabel =
        row.repoHost && row.repoPath
          ? `${row.repoHost}/${row.repoPath}`
          : row.repoPath || undefined;

      const short = row.redacted
        ? `Benny · ${row.status}${row.verdict ? ` (${row.verdict})` : ""}`
        : [
            `Benny ${row.status}`,
            row.verdict,
            row.repoPath || undefined,
          ]
            .filter(Boolean)
            .join(" · ");

      const title = row.redacted
        ? `Bug report ${row.id} (${row.status})`
        : row.summary
          ? truncateLine(row.summary, 110)
          : row.reportText
            ? truncateLine(row.reportText, 110)
            : `Bug report ${row.id}`;

      const subtitle = row.redacted
        ? repoLabel
          ? `${repoLabel} · ${row.status}`
          : undefined
        : [
            repoLabel,
            row.owner ? `owner: ${row.owner}` : undefined,
            row.tracker?.id,
          ]
            .filter(Boolean)
            .join(" · ") || undefined;

      const related =
        !row.redacted && row.pr !== undefined
          ? [{ kind: "pr" as const, repo: `${row.pr.host}/${row.pr.path}`, number: row.pr.number }]
          : undefined;

      return {
        id: `pstack.benny/${row.id}`,
        subject: { kind: "benny-report", id: row.id },
        severity,
        short,
        title,
        ...(subtitle === undefined ? {} : { subtitle }),
        origin: "external",
        measures: [
          { kind: "phase", name: row.status },
          { kind: "time", at: row.updatedAt, meaning: "since" },
        ],
        open: target.screen("pstack.studio", { view: "benny", report: row.id }),
        commands: ["benny.report"],
        ...(related === undefined ? {} : { related }),
        ...(row.reproduceRun ?? row.triageRun
          ? { run: row.reproduceRun ?? row.triageRun }
          : {}),
        sortAt: row.updatedAt,
      };
    },
  });

  return {
    sources: {
      runs: runsSource,
      benny: bennySource,
    },
    slices: [runsSlice, bennySlice],
    uiModule: pstackUiModule(),
  };
}

function reportPrIfPresent(
  pr: PstackBennyRow["pr"],
): { readonly pr?: PstackBennyRow["pr"] } {
  return pr === undefined ? {} : { pr };
}

/** Static `UiModule` manifest for `@niwa-labs/niwa-pstack`. */
export function pstackUiModule(): UiModule {
  return defineUiModule({
    id: "pstack",
    entry: fileURLToPath(new URL("./ui/index.tsx", import.meta.url)),
    screens: [
      {
        id: "pstack.studio",
        title: "Pstack Studio",
        params: z.object({
          view: z.enum(["overview", "runs", "decisions", "benny", "roles"]).optional(),
          run: z.string().optional(),
          report: z.string().optional(),
        }),
        layouts: ["full", "pane"],
        commands: [
          "workflow.start",
          "workflow.stop",
          "request.answer",
          "benny.report",
          "pstack.roles",
        ],
        description:
          "Pstack delivery studio: active and historical runs, phase timelines, sessions, decisions, Benny triage, roles, and launch composer.",
      },
      {
        id: "pstack.pr",
        title: "Pstack",
        params: z.object({
          repo: z.string().optional(),
          number: z.union([z.number().int().positive(), z.string()]).optional(),
          head: z.string().optional(),
        }),
        layouts: ["pane", "card", "full"],
        commands: ["pstack.pr.binding"],
        description:
          "Verified pstack author session and worktree provenance bound to a pull request head commit.",
      },
    ],
    related: [
      {
        kind: "pr",
        section: "pstack",
        title: "Pstack",
        screen: "pstack.pr",
      },
    ],
  });
}

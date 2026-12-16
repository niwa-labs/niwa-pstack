import { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Button, Spinner, StateRing, formatAgo, formatPayload, type WorkState } from "@niwa-labs/niwa/ui-kit";

import {
  STAGES,
  buildEntryPayload,
  formatRunDuration,
  groupPstackPlaybooks,
  isPstackWorkflow,
  normalizeOpenRequests,
  upsertRecentProject,
  type NormalizedRequest,
  type OrchestratorFlags,
  type ProjectProfile,
  type PstackWorkflowItem,
  type StageId,
} from "./pstack-meta.ts";
import { buildArgsFromFields, extractSchemaFields, initialFieldDrafts } from "./schema-utils.ts";

interface SeatInfo {
  readonly harness: string;
  readonly vendor?: string;
  readonly model?: string;
  readonly effort?: string;
  readonly box?: true;
}

interface RolesPayload {
  readonly lead: SeatInfo;
  readonly author: SeatInfo;
  readonly reviewer: SeatInfo;
  readonly verifier: SeatInfo;
  readonly judge?: SeatInfo;
}

interface WorkflowDetail {
  readonly id: string;
  readonly description: string;
  readonly versions: ReadonlyArray<{
    readonly version: string;
    readonly description?: string;
    readonly input?: unknown;
    readonly phases?: ReadonlyArray<{ readonly title: string; readonly detail?: string }>;
    readonly broken?: string;
  }>;
  readonly builtin?: { readonly plugin: string; readonly name: string };
}

interface RunEntry {
  readonly run: string;
  readonly name: string;
  readonly state: "running" | "paused" | "finished";
  readonly workflow?: string;
  readonly requestedAt: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly waiting?: string;
}

interface WorkflowInspection {
  readonly run: string;
  readonly status?: {
    readonly state: "running" | "paused" | "finished";
    readonly reason?: string;
    readonly waiting?: string;
    readonly outcome?: {
      readonly status: string;
      readonly result?: unknown;
      readonly error?: { readonly message: string };
    };
  };
  readonly origin?: {
    readonly label?: string;
    readonly workflow?: string;
    readonly requestedAt: string;
    readonly startedAt?: string;
    readonly finishedAt?: string;
  };
  readonly phases?: ReadonlyArray<{ readonly title: string; readonly state: "done" | "current" | "ahead" }>;
  readonly steps?: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly action: string;
    readonly status: string;
  }>;
}

const niwa = window.niwa;

const EMPTY_PROJECT: ProjectProfile = {
  id: "",
  label: "",
  host: "",
  path: "",
  local: "",
  worktrees: "",
  base: "main",
};

const DEFAULT_FLAGS: OrchestratorFlags = {
  reframe: false,
  noProse: false,
  confirm: false,
  dryRun: false,
};

function toWorkState(state: string, outcomeStatus?: string): WorkState {
  if (state === "running") return "running";
  if (state === "paused") return "waiting";
  if (state === "finished") {
    if (outcomeStatus === "failed") return "failed";
    if (outcomeStatus === "cancelled") return "stopped";
    return "done";
  }
  return "pending";
}

function LayersIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.5L14 5L8 8.5L2 5L8 1.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M2 8.2L8 11.7L14 8.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2 11.3L8 14.5L14 11.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.8L13.2 4V8C13.2 11.2 11 13.4 8 14.5C5 13.4 2.8 11.2 2.8 8V4L8 1.8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function App() {
  const [workflows, setWorkflows] = useState<PstackWorkflowItem[]>([]);
  const [roles, setRoles] = useState<RolesPayload | null>(null);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<StageId | "all">("all");
  const [launchMode, setLaunchMode] = useState<"orchestrator" | "playbook">("orchestrator");
  const [selectedPlaybookId, setSelectedPlaybookId] = useState<string | null>(null);
  const [playbookDetail, setPlaybookDetail] = useState<WorkflowDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [recentProjects, setRecentProjects] = useState<ProjectProfile[]>([]);
  const [project, setProject] = useState<ProjectProfile>(EMPTY_PROJECT);
  const [editingProject, setEditingProject] = useState(true);

  const [requestText, setRequestText] = useState("");
  const [flags, setFlags] = useState<OrchestratorFlags>(DEFAULT_FLAGS);
  const [extraMoreJson, setExtraMoreJson] = useState("");
  const [fieldDrafts, setFieldDrafts] = useState<Record<string, string | boolean>>({});
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [runs, setRuns] = useState<RunEntry[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [inspection, setInspection] = useState<WorkflowInspection | null>(null);
  const [loadingInspect, setLoadingInspect] = useState(false);

  const [openRequests, setOpenRequests] = useState<NormalizedRequest[]>([]);
  const [requestDrafts, setRequestDrafts] = useState<Record<string, string>>({});
  const [answeringId, setAnsweringId] = useState<string | null>(null);

  const entryWorkflow = useMemo(
    () => workflows.find((w) => w.builtin?.plugin === "pstack" && w.builtin.name === "entry") ?? null,
    [workflows],
  );

  const pstackWorkflowIds = useMemo(() => new Set(workflows.map((w) => w.id)), [workflows]);

  const loadWorkflows = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const res = await niwa.call<{ items: PstackWorkflowItem[] }>("workflow.list", {
        plugin: "pstack",
        limit: 100,
        detail: "full",
      });
      const list = Array.isArray(res?.items) ? res.items.filter(isPstackWorkflow) : [];
      setWorkflows(list);
    } catch (err) {
      setError(`Could not load pstack playbooks: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const loadRoles = useCallback(async () => {
    try {
      const data = await niwa.call<RolesPayload>("pstack.roles", {});
      setRoles(data);
      setRolesError(null);
    } catch (err) {
      setRoles(null);
      setRolesError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadRuns = useCallback(async () => {
    try {
      const res = await niwa.call<{ entries: RunEntry[] }>("workflow.runs", { limit: 40 });
      const entries = Array.isArray(res?.entries) ? res.entries : [];
      setRuns(entries);
      setSelectedRunId((prev) => prev ?? entries[0]?.run ?? null);
    } catch (err) {
      setError(`Could not load workflow runs: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const loadOpenRequests = useCallback(async () => {
    try {
      const raw = await niwa.requests.open({ to: { kind: "owner" } });
      setOpenRequests(normalizeOpenRequests(raw));
    } catch {
      // Keep existing list if request.open is momentarily unavailable.
    }
  }, []);

  const inspectRun = useCallback(async (runId: string) => {
    setLoadingInspect(true);
    try {
      const data = await niwa.call<WorkflowInspection>("workflow.inspect", {
        run: runId,
        includeResult: true,
        includeArgs: true,
        limit: 40,
      });
      setInspection(data);
    } catch (err) {
      setError(`Could not inspect ${runId}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingInspect(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const saved = await niwa.state.get<ProjectProfile[]>("recentProjects").catch(() => undefined);
      if (Array.isArray(saved) && saved.length > 0) {
        setRecentProjects(saved);
        setProject(saved[0]!);
        setEditingProject(false);
      }
      await Promise.all([loadWorkflows(), loadRoles(), loadRuns(), loadOpenRequests()]);
    })();

    const offState = niwa.state.on(({ key, value }) => {
      if (key === "recentProjects" && Array.isArray(value)) {
        setRecentProjects(value as ProjectProfile[]);
      }
    });

    const offRecords = niwa.records.on({ types: ["workflow.run.*", "request.*"] }, (record) => {
      if (record.type.startsWith("workflow.run.")) {
        const data = record.data as { run?: unknown } | null;
        const runId = typeof data?.run === "string" ? data.run : undefined;
        void loadRuns();
        setSelectedRunId((current) => {
          if (current && current === runId) void inspectRun(current);
          return current;
        });
      } else if (record.type.startsWith("request.")) {
        void loadOpenRequests();
      }
    });

    return () => {
      offState();
      offRecords();
    };
  }, [inspectRun, loadOpenRequests, loadRoles, loadRuns, loadWorkflows]);

  useEffect(() => {
    if (!selectedPlaybookId) {
      setPlaybookDetail(null);
      setFieldDrafts({});
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    void niwa
      .call<WorkflowDetail>("workflow.get", { id: selectedPlaybookId, includeSchemas: true })
      .then((res) => {
        if (cancelled) return;
        setPlaybookDetail(res);
        const fields = extractSchemaFields(res.versions?.[0]?.input, true);
        setFieldDrafts(fields ? initialFieldDrafts(fields) : {});
      })
      .catch((err) => {
        if (!cancelled) setError(`Could not read playbook schema: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlaybookId]);

  useEffect(() => {
    if (selectedRunId) void inspectRun(selectedRunId);
    else setInspection(null);
  }, [inspectRun, selectedRunId]);

  const groupedCatalog = useMemo(
    () => groupPstackPlaybooks(workflows, search, stageFilter),
    [search, stageFilter, workflows],
  );

  const pstackRuns = useMemo(() => {
    if (pstackWorkflowIds.size === 0) return runs;
    return runs.filter((entry) => !entry.workflow || pstackWorkflowIds.has(entry.workflow) || entry.name.startsWith("pstack"));
  }, [pstackWorkflowIds, runs]);

  const activeRunCount = useMemo(
    () => pstackRuns.filter((entry) => entry.state === "running" || entry.state === "paused").length,
    [pstackRuns],
  );

  const selectedPlaybook = useMemo(
    () => workflows.find((w) => w.id === selectedPlaybookId) ?? null,
    [selectedPlaybookId, workflows],
  );

  const playbookFields = useMemo(
    () => extractSchemaFields(playbookDetail?.versions?.[0]?.input, true),
    [playbookDetail],
  );

  const saveCurrentProject = async (): Promise<ProjectProfile[]> => {
    const updated = upsertRecentProject(recentProjects, project);
    setRecentProjects(updated);
    setProject(updated[0]!);
    setEditingProject(false);
    try {
      await niwa.state.set("recentProjects", updated);
    } catch (err) {
      setError(`Could not save project profile: ${err instanceof Error ? err.message : String(err)}`);
    }
    return updated;
  };

  const handleSelectPlaybook = (item: PstackWorkflowItem) => {
    setSelectedPlaybookId(item.id);
    setLaunchMode("playbook");
    setError(null);
  };

  const handleLaunch = async () => {
    setError(null);
    let targetId: string | undefined;
    let args: Record<string, unknown>;
    let label: string;

    if (launchMode === "orchestrator") {
      if (!entryWorkflow) {
        setError("pstack entry workflow is not registered on this host.");
        return;
      }
      let parsedMore: Record<string, unknown> | undefined;
      if (extraMoreJson.trim() !== "") {
        try {
          const parsed = JSON.parse(extraMoreJson);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            setError("Extra playbook fields must be a JSON object.");
            return;
          }
          parsedMore = parsed as Record<string, unknown>;
        } catch (err) {
          setError(`Invalid extra fields JSON: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
      }
      const built = buildEntryPayload({
        request: requestText,
        project,
        flags,
        more: parsedMore,
      });
      if (!built.ok) {
        setError(built.error);
        return;
      }
      targetId = entryWorkflow.id;
      args = built.args;
      label = flags.dryRun ? `dry-run: ${requestText.trim().slice(0, 48)}` : requestText.trim().slice(0, 60);
    } else {
      if (!selectedPlaybook) {
        setError("Select a playbook from the catalog first.");
        return;
      }
      const task = requestText.trim();
      const baseFields = buildEntryPayload({ request: task || selectedPlaybook.description, project, flags: DEFAULT_FLAGS });
      if (!baseFields.ok) {
        setError(baseFields.error);
        return;
      }
      const extraArgs = playbookFields && playbookFields.length > 0
        ? buildArgsFromFields(playbookFields, fieldDrafts)
        : { ok: true as const, value: {} };
      if (!extraArgs.ok) {
        setError(extraArgs.error);
        return;
      }
      const name = selectedPlaybook.builtin?.name ?? "";
      targetId = selectedPlaybook.id;
      if (name === "suite") {
        args = {
          repo: baseFields.args.repo,
          worktrees: baseFields.args.worktrees,
          base: baseFields.args.base,
        };
      } else if (name === "upstream-sync") {
        args = {
          repo: { local: project.local.trim() },
          worktrees: project.worktrees.trim(),
          base: project.base.trim() || "main",
          ...extraArgs.value,
        };
      } else {
        if (!task) {
          setError("Enter a task description for this playbook.");
          return;
        }
        args = {
          task,
          repo: baseFields.args.repo,
          worktrees: baseFields.args.worktrees,
          base: baseFields.args.base,
          ...extraArgs.value,
        };
      }
      label = `${name}: ${(task || project.label || project.path).slice(0, 50)}`;
    }

    setLaunching(true);
    try {
      await saveCurrentProject();
      const started = await niwa.call<{ run: string }>("workflow.start", {
        id: targetId,
        args,
        label,
      });
      setSelectedRunId(started.run);
      await Promise.all([loadRuns(), inspectRun(started.run), loadOpenRequests()]);
    } catch (err) {
      setError(`Launch failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLaunching(false);
    }
  };

  const handleAnswerChoice = async (req: NormalizedRequest, optionId: string) => {
    setAnsweringId(req.id);
    setError(null);
    try {
      await niwa.requests.answer(req.id, { ids: [optionId] });
      await Promise.all([loadOpenRequests(), loadRuns()]);
      if (req.runId && req.runId === selectedRunId) void inspectRun(req.runId);
    } catch (err) {
      setError(`Could not submit decision: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAnsweringId(null);
    }
  };

  const handleAnswerText = async (req: NormalizedRequest) => {
    const text = (requestDrafts[req.id] ?? "").trim();
    if (!text) return;
    setAnsweringId(req.id);
    setError(null);
    try {
      await niwa.requests.answer(req.id, { text });
      setRequestDrafts((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      await Promise.all([loadOpenRequests(), loadRuns()]);
      if (req.runId && req.runId === selectedRunId) void inspectRun(req.runId);
    } catch (err) {
      setError(`Could not submit reply: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAnsweringId(null);
    }
  };

  const roleEntries = useMemo(() => {
    if (!roles) return [];
    const list: Array<{ name: string; seat: SeatInfo }> = [
      { name: "lead", seat: roles.lead },
      { name: "author", seat: roles.author },
      { name: "reviewer", seat: roles.reviewer },
      { name: "verifier", seat: roles.verifier },
    ];
    if (roles.judge) list.push({ name: "judge", seat: roles.judge });
    return list;
  }, [roles]);

  return (
    <div className="workbench">
      <header className="topbar">
        <div className="brand-group">
          <span className="brand-mark"><LayersIcon /></span>
          <h1>Pstack Workbench</h1>
          <Badge variant="secondary">{Math.max(0, workflows.length - (entryWorkflow ? 1 : 0))} playbooks</Badge>
          <Badge variant="outline">{activeRunCount} active</Badge>
          {openRequests.length > 0 ? (
            <Badge variant="secondary">{openRequests.length} waiting</Badge>
          ) : null}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void Promise.all([loadWorkflows(), loadRoles(), loadRuns(), loadOpenRequests()])}
          >
            Refresh
          </Button>
        </div>
      </header>

      <div className="roles-strip" aria-label="Role bindings">
        <span className="subtext" style={{ fontWeight: 600 }}>Seats</span>
        {roleEntries.length > 0 ? (
          roleEntries.map(({ name, seat }) => (
            <span key={name} className="role-chip">
              <span className="role-label">{name}</span>
              <span className="role-value">
                {seat.harness}
                {seat.model ? `/${seat.model}` : ""}
              </span>
              {seat.box ? (
                <span title="Boxed worktree author" style={{ display: "inline-flex", color: "var(--state-done)" }}>
                  <ShieldIcon />
                </span>
              ) : null}
              {seat.vendor ? <Badge variant="outline">{seat.vendor}</Badge> : null}
            </span>
          ))
        ) : rolesError ? (
          <span className="subtext">Roles unavailable: {rolesError}</span>
        ) : (
          <span className="subtext">Loading seats…</span>
        )}
      </div>

      {error ? (
        <div style={{ padding: "0.7rem 1.2rem 0" }}>
          <div className="alert" role="alert">
            <span>{error}</span>
            <Button variant="ghost" size="xs" onClick={() => setError(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}

      <div className="shell-grid">
        <aside className="catalog-pane">
          <div className="section-head">
            <h2>Playbooks</h2>
            <Button
              variant={launchMode === "orchestrator" ? "default" : "outline"}
              size="xs"
              onClick={() => {
                setLaunchMode("orchestrator");
                setSelectedPlaybookId(null);
              }}
            >
              Auto
            </Button>
          </div>

          <input
            type="search"
            placeholder="Filter playbooks…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className="stage-pills">
            <button
              type="button"
              className={`stage-pill${stageFilter === "all" ? " active" : ""}`}
              onClick={() => setStageFilter("all")}
            >
              All
            </button>
            {STAGES.map((stage) => (
              <button
                key={stage.id}
                type="button"
                className={`stage-pill${stageFilter === stage.id ? " active" : ""}`}
                onClick={() => setStageFilter(stage.id)}
              >
                {stage.short}
              </button>
            ))}
          </div>

          {loadingCatalog ? (
            <div className="empty-box">
              <Spinner /> Loading catalog…
            </div>
          ) : groupedCatalog.length === 0 ? (
            <div className="empty-box">No pstack playbooks match this filter.</div>
          ) : (
            <div className="catalog-scroll">
              {groupedCatalog.map(({ stage, items }) => (
                <div key={stage.id} className="stage-group">
                  <div className="stage-label">{stage.label}</div>
                  {items.map((item) => {
                    const name = item.builtin?.name ?? item.id;
                    const selected = launchMode === "playbook" && item.id === selectedPlaybookId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`playbook-item${selected ? " selected" : ""}`}
                        onClick={() => handleSelectPlaybook(item)}
                      >
                        <div className="playbook-name">
                          <span className="mono">{name}</span>
                          {item.broken ? <Badge variant="destructive">broken</Badge> : null}
                        </div>
                        <div className="playbook-desc">{item.description}</div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </aside>

        <main className="workspace-pane">
          <section className="panel">
            <div className="section-head">
              <div>
                <h2 style={{ fontSize: "0.96rem" }}>
                  {launchMode === "orchestrator"
                    ? "Orchestrator Launch"
                    : selectedPlaybook?.builtin?.name ?? "Direct Playbook"}
                </h2>
                <div className="subtext">
                  {launchMode === "orchestrator"
                    ? "Routes your request to the right pstack playbook, or reframes vague tasks first."
                    : selectedPlaybook?.description ?? "Select a playbook from the catalog."}
                </div>
              </div>
              <div className="mode-switch">
                <button
                  type="button"
                  className={`mode-tab${launchMode === "orchestrator" ? " active" : ""}`}
                  onClick={() => setLaunchMode("orchestrator")}
                >
                  Auto (Orchestrator)
                </button>
                <button
                  type="button"
                  className={`mode-tab${launchMode === "playbook" ? " active" : ""}`}
                  onClick={() => {
                    setLaunchMode("playbook");
                    if (!selectedPlaybookId) {
                      const first = groupedCatalog[0]?.items[0];
                      if (first) setSelectedPlaybookId(first.id);
                    }
                  }}
                >
                  Direct Playbook
                </button>
              </div>
            </div>

            <div className="project-bar">
              <div className="field">
                <label className="field-label">Target Repository</label>
                {recentProjects.length > 0 ? (
                  <select
                    value={project.local}
                    onChange={(e) => {
                      const found = recentProjects.find((item) => item.local === e.target.value);
                      if (found) {
                        setProject(found);
                        setEditingProject(false);
                      } else {
                        setProject(EMPTY_PROJECT);
                        setEditingProject(true);
                      }
                    }}
                  >
                    {recentProjects.map((item) => (
                      <option key={item.local} value={item.local}>
                        {item.label} ({item.host}/{item.path} · {item.base})
                      </option>
                    ))}
                    <option value="">+ New repository profile…</option>
                  </select>
                ) : (
                  <div className="subtext">Configure the repository and worktrees folder once; saved in Niwa state.</div>
                )}
              </div>
              <Button variant="outline" size="sm" onClick={() => setEditingProject((v) => !v)}>
                {editingProject ? "Hide Paths" : "Edit Paths"}
              </Button>
            </div>

            {editingProject ? (
              <div className="project-fields">
                <div className="field">
                  <label className="field-label">Local checkout path</label>
                  <input
                    type="text"
                    className="mono"
                    placeholder="/work/project"
                    value={project.local}
                    onChange={(e) => setProject((prev) => ({ ...prev, local: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Niwa worktrees folder</label>
                  <input
                    type="text"
                    className="mono"
                    placeholder="/home/user/.niwa/worktrees"
                    value={project.worktrees}
                    onChange={(e) => setProject((prev) => ({ ...prev, worktrees: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Forge host</label>
                  <input
                    type="text"
                    className="mono"
                    placeholder="gitlab.example.com"
                    value={project.host}
                    onChange={(e) => setProject((prev) => ({ ...prev, host: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Forge project path</label>
                  <input
                    type="text"
                    className="mono"
                    placeholder="acme/billing"
                    value={project.path}
                    onChange={(e) => setProject((prev) => ({ ...prev, path: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Base branch</label>
                  <input
                    type="text"
                    className="mono"
                    placeholder="main"
                    value={project.base}
                    onChange={(e) => setProject((prev) => ({ ...prev, base: e.target.value }))}
                  />
                </div>
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <Button variant="outline" size="sm" onClick={() => void saveCurrentProject()}>
                    Save Project Profile
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="field">
              <label className="field-label">
                {launchMode === "orchestrator" ? "Request" : "Task"}
              </label>
              <textarea
                className="prompt-area"
                placeholder={
                  launchMode === "orchestrator"
                    ? "Describe the goal, symptom, decision, or check in plain words…"
                    : `Describe the task for ${selectedPlaybook?.builtin?.name ?? "this playbook"}…`
                }
                value={requestText}
                onChange={(e) => setRequestText(e.target.value)}
              />
            </div>

            {launchMode === "orchestrator" ? (
              <>
                <div className="toggle-grid">
                  <label className="toggle-card">
                    <input
                      type="checkbox"
                      checked={flags.reframe}
                      onChange={(e) => setFlags((prev) => ({ ...prev, reframe: e.target.checked }))}
                    />
                    <div>
                      <div className="toggle-title">Reframe first</div>
                      <div className="toggle-hint">Disambiguate vague descriptions and rewrite with expert vocabulary before routing.</div>
                    </div>
                  </label>
                  <label className="toggle-card">
                    <input
                      type="checkbox"
                      checked={flags.noProse}
                      onChange={(e) => setFlags((prev) => ({ ...prev, noProse: e.target.checked }))}
                    />
                    <div>
                      <div className="toggle-title">No-prose discipline</div>
                      <div className="toggle-hint">Encode enforceable rules in code, types, lints, or tests instead of markdown bloat.</div>
                    </div>
                  </label>
                  <label className="toggle-card">
                    <input
                      type="checkbox"
                      checked={flags.confirm}
                      onChange={(e) => setFlags((prev) => ({ ...prev, confirm: e.target.checked }))}
                    />
                    <div>
                      <div className="toggle-title">Confirm before launch</div>
                      <div className="toggle-hint">Pause for inline owner approval (proceed, reframe, or cancel) after routing.</div>
                    </div>
                  </label>
                  <label className="toggle-card">
                    <input
                      type="checkbox"
                      checked={flags.dryRun}
                      onChange={(e) => setFlags((prev) => ({ ...prev, dryRun: e.target.checked }))}
                    />
                    <div>
                      <div className="toggle-title">Dry run</div>
                      <div className="toggle-hint">Preview the chosen playbook and validated fields without starting the child run.</div>
                    </div>
                  </label>
                </div>

                <div className="field">
                  <label className="field-label">Structured options (`more`, optional JSON)</label>
                  <textarea
                    className="json-area"
                    placeholder='e.g. {"mode":"lean","file":"Proof.lean","theorem":"main_thm"} or {"pr":42,"mode":"check"}'
                    value={extraMoreJson}
                    onChange={(e) => setExtraMoreJson(e.target.value)}
                  />
                </div>
              </>
            ) : loadingDetail ? (
              <div className="empty-box">
                <Spinner /> Reading playbook schema…
              </div>
            ) : playbookFields && playbookFields.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                {playbookDetail?.versions?.[0]?.phases && playbookDetail.versions[0].phases.length > 0 ? (
                  <div className="phase-track">
                    {playbookDetail.versions[0].phases.map((p) => (
                      <span key={p.title} className="phase-pill">
                        {p.title}
                      </span>
                    ))}
                  </div>
                ) : null}
                {playbookFields.map((field) => (
                  <div key={field.name} className="field">
                    <label className="field-label">
                      <span className="mono">{field.name}</span>
                      {field.required ? <Badge variant="secondary">required</Badge> : null}
                    </label>
                    {field.description ? <div className="field-help">{field.description}</div> : null}
                    {field.kind === "boolean" ? (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.82rem" }}>
                        <input
                          type="checkbox"
                          checked={Boolean(fieldDrafts[field.name])}
                          onChange={(e) => setFieldDrafts((prev) => ({ ...prev, [field.name]: e.target.checked }))}
                        />
                        <span>Enabled</span>
                      </label>
                    ) : field.kind === "enum" ? (
                      <select
                        value={String(fieldDrafts[field.name] ?? "")}
                        onChange={(e) => setFieldDrafts((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      >
                        {!field.required ? <option value="">(default)</option> : null}
                        {(field.enumValues ?? []).map((opt) => (
                          <option key={String(opt)} value={String(opt)}>
                            {String(opt)}
                          </option>
                        ))}
                      </select>
                    ) : field.kind === "json" ? (
                      <textarea
                        className="json-area"
                        placeholder="{}"
                        value={String(fieldDrafts[field.name] ?? "")}
                        onChange={(e) => setFieldDrafts((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      />
                    ) : (
                      <input
                        type={field.kind === "number" || field.kind === "integer" ? "number" : "text"}
                        step={field.kind === "integer" ? 1 : "any"}
                        value={String(fieldDrafts[field.name] ?? "")}
                        onChange={(e) => setFieldDrafts((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      />
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="subtext">Uses standard repository and task inputs; no extra parameters required.</div>
            )}

            <div className="launch-footer">
              <div className="subtext mono">
                {launchMode === "orchestrator"
                  ? entryWorkflow ? `entry · ${entryWorkflow.id}` : "entry not registered"
                  : selectedPlaybook ? `${selectedPlaybook.builtin?.name ?? selectedPlaybook.id} · ${selectedPlaybook.id}` : "no playbook selected"}
              </div>
              <Button variant="default" disabled={launching} onClick={() => void handleLaunch()}>
                {launching ? <Spinner /> : null}
                {launching
                  ? "Starting…"
                  : launchMode === "orchestrator"
                    ? flags.dryRun ? "Preview Route" : "Launch with Pstack"
                    : `Run ${selectedPlaybook?.builtin?.name ?? "Playbook"}`}
              </Button>
            </div>
          </section>

          {selectedRunId ? (
            <section className="panel">
              <div className="section-head">
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <StateRing
                    state={toWorkState(
                      inspection?.status?.state ?? "running",
                      inspection?.status?.outcome?.status,
                    )}
                  />
                  <h3>Run Inspector</h3>
                  <span className="subtext mono">{selectedRunId}</span>
                </div>
                <Button variant="outline" size="xs" onClick={() => niwa.ui.openRun(selectedRunId)}>
                  Open Run
                </Button>
              </div>

              {loadingInspect && !inspection ? (
                <div className="empty-box">
                  <Spinner /> Inspecting {selectedRunId}…
                </div>
              ) : inspection ? (
                <>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.45rem" }}>
                    <Badge variant="secondary">
                      {inspection.status?.outcome?.status ?? inspection.status?.state ?? "unknown"}
                    </Badge>
                    <span className="subtext mono">
                      duration {formatRunDuration(inspection.origin?.startedAt ?? inspection.origin?.requestedAt, inspection.origin?.finishedAt)}
                    </span>
                    {inspection.origin?.label ? <span className="subtext">{inspection.origin.label}</span> : null}
                  </div>

                  {inspection.phases && inspection.phases.length > 0 ? (
                    <div className="phase-track">
                      {inspection.phases.map((phase) => (
                        <span key={phase.title} className={`phase-pill ${phase.state}`}>
                          {phase.title}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {inspection.status?.waiting ? (
                    <div className="subtext">Waiting: {inspection.status.waiting}</div>
                  ) : null}
                  {inspection.status?.reason ? (
                    <div className="alert"><span>{inspection.status.reason}</span></div>
                  ) : null}

                  {inspection.status?.outcome?.result !== undefined ? (
                    <div>
                      <div className="subtext" style={{ marginBottom: "0.25rem" }}>Result</div>
                      <pre className="payload-pre">{formatPayload(inspection.status.outcome.result)}</pre>
                    </div>
                  ) : inspection.status?.outcome?.error ? (
                    <div className="alert"><span>{inspection.status.outcome.error.message}</span></div>
                  ) : null}
                </>
              ) : null}
            </section>
          ) : null}
        </main>

        <aside className="pipeline-pane">
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            <div className="section-head">
              <h2>Owner Decisions</h2>
              <Badge variant={openRequests.length > 0 ? "secondary" : "outline"}>{openRequests.length}</Badge>
            </div>
            {openRequests.length === 0 ? (
              <div className="empty-box">No open owner approvals or questions.</div>
            ) : (
              openRequests.map((req) => (
                <div key={req.id} className="request-card">
                  <div className="section-head">
                    <span className="mono subtext">{req.id}</span>
                    {req.runId ? (
                      <Button variant="ghost" size="xs" onClick={() => setSelectedRunId(req.runId!)}>
                        {req.runId}
                      </Button>
                    ) : null}
                  </div>
                  <div className="request-prompt">{req.prompt}</div>
                  {req.kind === "choice" ? (
                    <div className="request-actions">
                      {req.options.map((opt) => (
                        <Button
                          key={opt.id}
                          variant={opt.id === "proceed" || opt.id === "go" ? "default" : "outline"}
                          size="xs"
                          disabled={answeringId === req.id}
                          onClick={() => void handleAnswerChoice(req, opt.id)}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <div style={{ display: "flex", gap: "0.4rem" }}>
                      <input
                        type="text"
                        placeholder="Type answer…"
                        value={requestDrafts[req.id] ?? ""}
                        onChange={(e) => setRequestDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                      />
                      <Button
                        variant="default"
                        size="xs"
                        disabled={answeringId === req.id}
                        onClick={() => void handleAnswerText(req)}
                      >
                        Send
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", minHeight: 0, flex: 1 }}>
            <div className="section-head">
              <h2>Live Pipeline</h2>
              <span className="subtext">{pstackRuns.length} runs</span>
            </div>
            {pstackRuns.length === 0 ? (
              <div className="empty-box">No pstack runs recorded yet. Launch a request to start tracking live phases.</div>
            ) : (
              <div className="run-list">
                {pstackRuns.map((entry) => (
                  <div
                    key={entry.run}
                    className={`run-row${entry.run === selectedRunId ? " selected" : ""}`}
                    onClick={() => setSelectedRunId(entry.run)}
                  >
                    <div className="run-row-main">
                      <StateRing state={toWorkState(entry.state)} />
                      <div style={{ minWidth: 0 }}>
                        <div className="run-name">{entry.name}</div>
                        <div className="subtext mono">
                          {entry.run} · {formatAgo(entry.requestedAt)} · {formatRunDuration(entry.startedAt ?? entry.requestedAt, entry.finishedAt)}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                      <Badge variant="outline">{entry.state}</Badge>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          niwa.ui.openRun(entry.run);
                        }}
                      >
                        Open
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<App />);
}

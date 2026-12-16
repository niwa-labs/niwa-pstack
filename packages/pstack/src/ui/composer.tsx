/**
 * Pstack Studio task launch composer (migrated from `examples/pstack-studio/composer.tsx`).
 */

import { useEffect, useRef, useState, type ReactElement } from "react";
import { target, useNavigation, type NiwaClient } from "@niwa-labs/niwa/ui";
import { Alert, Badge, Button, Card, Disclosure, Spinner, Textarea } from "@niwa-labs/niwa/ui-kit";

import {
  errorMessage,
  listGitRoots,
  loadEntrySchema,
  resolveGitRoot,
  type EntryWorkflowSchema,
  type GitRootCatalog,
  type GitRootItem,
} from "./data.ts";

const TEMPLATES: readonly (readonly [string, string])[] = [
  ["Fix a bug", "Investigate why …, fix the root cause, and verify the fix."],
  ["Design feature", "Design …, compare options, and propose an implementation plan."],
  ["Review changes", "Audit changes in …, identify risks, and check test coverage."],
  ["Investigate code", "Explain how … works with source references."],
];

export interface ComposerProps {
  readonly client: NiwaClient;
  readonly entry?: EntryWorkflowSchema;
  readonly allowed: boolean;
  readonly onStarted: () => void;
}

export function RunComposer({ client, entry, allowed, onStarted }: ComposerProps): ReactElement {
  const nav = useNavigation();
  const props = entry?.schema?.properties ?? {};
  const [catalog, setCatalog] = useState<GitRootCatalog | null>(null);
  const [rootsError, setRootsError] = useState<string>("");
  const [reloadTick, setReloadTick] = useState(0);
  const [task, setTask] = useState("");
  const [dryRun, setDryRun] = useState(props.dryRun?.default === true);
  const [confirm, setConfirm] = useState(props.confirm?.default === true);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [startedRun, setStartedRun] = useState("");
  const selectedIdRef = useRef<string | undefined>(undefined);
  const submitLock = useRef(false);

  useEffect(() => {
    let active = true;
    setRootsError("");
    listGitRoots(client, selectedIdRef.current).then(
      (res) => {
        if (!active) return;
        selectedIdRef.current = res.selected?.id;
        setCatalog(res);
      },
      (err) => {
        if (!active) return;
        setRootsError(`Project registry unavailable: ${errorMessage(err)}`);
      },
    );
    return () => {
      active = false;
    };
  }, [client, reloadTick]);

  const project = catalog?.selected;

  function selectProject(next: GitRootItem): void {
    if (!catalog || busy || next.id === project?.id) return;
    selectedIdRef.current = next.id;
    setCatalog({ ...catalog, selected: next });
    setSubmitError("");
    void client.state.set("pstack.selectedRootId", next.id).catch(() => {});
  }

  const canLaunch =
    Boolean(project) &&
    task.trim().length > 0 &&
    !task.includes("…") &&
    Boolean(entry) &&
    allowed &&
    !busy;

  async function launch(): Promise<void> {
    if (!canLaunch || !entry || !project || submitLock.current) return;
    submitLock.current = true;
    setBusy(true);
    setSubmitError("");
    setStartedRun("");
    try {
      const current = await loadEntrySchema(client);
      if (current.id !== entry.id || current.version !== entry.version) {
        throw new Error("The pstack entry workflow version changed. Reload before starting.");
      }
      const request = task.trim();
      const destination = await resolveGitRoot(client, project);
      const args: Record<string, unknown> = {
        request,
        repo: destination.repo,
        worktrees: destination.worktrees,
      };
      if (props.base) args.base = destination.base;
      if (props.dryRun?.type === "boolean") args.dryRun = dryRun;
      if (props.confirm?.type === "boolean") args.confirm = confirm;

      const res = await client.call<{ run?: string }>("workflow.start", {
        id: entry.id,
        version: entry.version,
        directory: destination.repo.local,
        args,
        label: request.replace(/\s+/g, " ").slice(0, 70),
        wait: false,
      });
      if (!res?.run) throw new Error("Host did not confirm a run id.");
      setStartedRun(res.run);
      setTask("");
      onStarted();
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setBusy(false);
      submitLock.current = false;
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold">Start a Pstack Run</h3>
          <p className="text-xs text-muted-foreground">
            Route a delivery request through the installed pstack entry orchestrator.
          </p>
        </div>
        {entry ? <Badge variant="secondary">entry ready</Badge> : <Badge variant="outline">entry unavailable</Badge>}
      </div>

      {rootsError ? (
        <Alert className="flex items-center justify-between gap-2">
          <span>{rootsError}</span>
          <Button type="button" size="xs" variant="outline" onClick={() => setReloadTick((n) => n + 1)}>
            Retry
          </Button>
        </Alert>
      ) : !catalog ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          <span>Loading registered projects…</span>
        </div>
      ) : catalog.roots.length === 0 ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border p-3 text-xs text-muted-foreground">
          <span>No registered Git roots found. Register a repository with git.root.register.</span>
          <Button type="button" size="xs" variant="ghost" onClick={() => setReloadTick((n) => n + 1)}>
            Refresh
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Target project">
            {catalog.roots.map((root) => {
              const isSelected = project?.id === root.id;
              return (
                <Button
                  key={root.id}
                  type="button"
                  size="xs"
                  variant={isSelected ? "default" : "outline"}
                  aria-pressed={isSelected}
                  disabled={busy}
                  onClick={() => selectProject(root)}
                >
                  {root.name}
                </Button>
              );
            })}
          </div>
          {project ? (
            <p className="text-xs text-muted-foreground">
              {project.remote ? `${project.remote.host}/${project.remote.path}` : "local repository"} · base{" "}
              <span className="font-mono">{project.base}</span>
            </p>
          ) : null}
        </div>
      )}

      <Textarea
        rows={3}
        aria-label="Task description"
        placeholder="Describe what needs to be built, fixed, investigated, or verified…"
        value={task}
        disabled={busy}
        maxLength={props.request?.maxLength ?? 4000}
        onChange={(e) => setTask(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void launch();
          }
        }}
      />

      {!task ? (
        <div className="flex flex-wrap gap-1.5">
          {TEMPLATES.map(([label, prompt]) => (
            <Button key={label} type="button" size="xs" variant="ghost" onClick={() => setTask(prompt)}>
              {label}
            </Button>
          ))}
        </div>
      ) : null}

      {(props.dryRun?.type === "boolean" || props.confirm?.type === "boolean") ? (
        <Disclosure label="Launch options">
          <div className="flex flex-wrap gap-4 py-1 text-xs">
            {props.dryRun?.type === "boolean" ? (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={dryRun}
                  disabled={busy}
                  onChange={(e) => setDryRun(e.target.checked)}
                />
                <span>Dry run (route only)</span>
              </label>
            ) : null}
            {props.confirm?.type === "boolean" ? (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={confirm}
                  disabled={busy}
                  onChange={(e) => setConfirm(e.target.checked)}
                />
                <span>Ask confirmation before running playbook</span>
              </label>
            ) : null}
          </div>
        </Disclosure>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          {!allowed ? "Caller lacks workflow.start permission." : dryRun ? "Dry run enabled" : confirm ? "Confirmation required" : ""}
        </div>
        <div className="flex items-center gap-2">
          {startedRun ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => nav.navigate(target.screen("pstack.studio", { run: startedRun }))}
            >
              Open {startedRun}
            </Button>
          ) : null}
          <Button type="button" size="sm" disabled={!canLaunch} onClick={() => void launch()}>
            {busy ? "Starting…" : "Start Run"}
          </Button>
        </div>
      </div>

      {submitError ? <Alert>{submitError}</Alert> : null}
    </Card>
  );
}

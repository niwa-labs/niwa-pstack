/**
 * Pstack Studio run detail panel: phase timeline, steps, sessions, artifacts, decisions, and guarded stop.
 */

import { useRef, useState, type ReactElement } from "react";
import { target, useNavigation, type NiwaClient } from "@niwa-labs/niwa/ui";
import {
  Alert,
  Badge,
  Button,
  Card,
  Disclosure,
  FileRef,
  IdChip,
  PageSection,
  StateRing,
  formatAgo,
} from "@niwa-labs/niwa/ui-kit";

import {
  cleanText,
  errorMessage,
  extractArtifacts,
  inspectRun,
  isFinishedState,
  runStatusLabel,
  runTitle,
  runWorkState,
  type Dict,
  type StudioData,
} from "./data.ts";
import { PstackDecisionCard } from "./decisions.tsx";

function StopRunControl({
  client,
  run,
  onStopped,
}: {
  readonly client: NiwaClient;
  readonly run: string;
  readonly onStopped: () => void;
}): ReactElement {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const lockRef = useRef(false);

  async function confirmStop(): Promise<void> {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setError("");
    try {
      const fresh = await inspectRun(client, run);
      if (!isFinishedState(fresh.status)) {
        await client.call("workflow.stop", { run });
      }
      setNote("Stop requested; refreshing run state…");
      onStopped();
    } catch (err) {
      setError(`Could not stop run: ${errorMessage(err)}`);
    } finally {
      setBusy(false);
      lockRef.current = false;
    }
  }

  if (note) return <p className="text-xs text-muted-foreground">{note}</p>;
  if (error) return <Alert>{error}</Alert>;
  if (confirmOpen) {
    return (
      <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
        <p className="text-xs">
          Stop run <span className="font-mono">{run}</span>? In-flight steps will be cancelled.
        </p>
        <div className="flex items-center gap-2">
          <Button type="button" size="xs" variant="destructive" disabled={busy} onClick={() => void confirmStop()}>
            {busy ? "Stopping…" : "Confirm Stop"}
          </Button>
          <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setConfirmOpen(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }
  return (
    <Button type="button" size="xs" variant="destructive" onClick={() => setConfirmOpen(true)}>
      Stop Run
    </Button>
  );
}

export interface RunDetailProps {
  readonly client: NiwaClient;
  readonly data: StudioData;
  readonly onReload: () => void;
  readonly onBack: () => void;
}

export function PstackRunDetail({ client, data, onReload, onBack }: RunDetailProps): ReactElement {
  const nav = useNavigation();
  const row = data.selectedRun;
  const view = data.inspected ?? {};
  const statusObj = (view.status ?? {}) as Dict;
  const result = statusObj.outcome?.result;
  const body = result?.status === "ran" ? result.result : result;
  const runId = row?.run ?? String(view.run ?? "");
  const title = row ? runTitle(row) : runId;
  const runDecisions = data.decisions.filter((d) => d.run === runId);

  const summary = [
    statusObj.outcome?.error?.message,
    body?.summary,
    body?.reason,
    body?.answer,
    body?.task,
    typeof body === "string" ? body : undefined,
    statusObj.reason,
    statusObj.waiting,
  ].find((x): x is string => typeof x === "string" && x.trim().length > 0);

  const goal = [
    statusObj.invocation?.args?.request,
    view.invocation?.args?.request,
    row?.about,
  ].find((x): x is string => typeof x === "string" && x.trim().length > 0 && x !== title);

  const artifacts = extractArtifacts(result);
  const sessions = new Map<string, Dict>(
    (Array.isArray(view.sessions) ? view.sessions : []).map((s: Dict) => [String(s.id), s]),
  );
  for (const step of Array.isArray(view.steps) ? view.steps : []) {
    if (typeof step.session === "string" && !sessions.has(step.session)) {
      sessions.set(step.session, { id: step.session, end: step.sessionEndRecord });
    }
  }

  const timelineParts: Dict[] =
    Array.isArray(view.phases) && view.phases.length > 0
      ? view.phases
      : Array.isArray(view.steps)
        ? view.steps
        : [];

  const needsOwner = row ? data.needsDecision(row) : runDecisions.length > 0;
  const stateSource = row ?? { state: statusObj.state };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="xs" variant="ghost" onClick={onBack}>
            ← All runs
          </Button>
          <StateRing state={runWorkState(stateSource, needsOwner)} />
          <h2 className="text-base font-semibold">{title}</h2>
          <Badge variant={needsOwner ? "default" : "secondary"}>
            {runStatusLabel(stateSource, needsOwner)}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {runId ? <IdChip id={runId} short /> : null}
          {row?.requestedAt ? (
            <span className="text-xs text-muted-foreground">{formatAgo(row.requestedAt)}</span>
          ) : null}
          <Button type="button" size="xs" variant="outline" onClick={onReload}>
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="space-y-3 p-4">
            {row?.directory ? (
              <div className="text-xs text-muted-foreground">
                Project: <span className="font-mono">{row.directory}</span>
              </div>
            ) : null}
            {goal ? <p className="text-sm">{cleanText(goal, 400)}</p> : null}
            {summary ? (
              <div className="space-y-1 border-t border-border pt-3">
                <div className="text-xs font-medium text-muted-foreground">
                  {isFinishedState(statusObj) ? "Outcome" : "Current Status"}
                </div>
                <p className="text-sm">{cleanText(summary, 500)}</p>
              </div>
            ) : null}
          </Card>

          {runDecisions.length > 0 ? (
            <PageSection title="Decisions Required">
              <div className="space-y-3">
                {runDecisions.map((decision) => (
                  <PstackDecisionCard
                    key={decision.signature}
                    client={client}
                    decision={decision}
                    runName={title}
                    allowed={data.can("request.answer")}
                    onResolved={onReload}
                  />
                ))}
              </div>
            </PageSection>
          ) : null}

          {timelineParts.length > 0 ? (
            <PageSection title="Timeline & Phases">
              <Card className="divide-y divide-border p-0">
                {timelineParts.map((part, idx) => {
                  const state = runWorkState(part);
                  const label = cleanText(part.title || part.label || part.key, 96, `Step ${String(idx + 1)}`);
                  return (
                    <div key={`${label}-${String(idx)}`} className="flex items-start justify-between gap-3 p-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <StateRing state={state} className="mt-1" />
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-sm font-medium">{label}</div>
                          {part.detail ? (
                            <p className="text-xs text-muted-foreground">{cleanText(part.detail, 240)}</p>
                          ) : null}
                          {part.action ? (
                            <span className="font-mono text-[11px] text-muted-foreground">{String(part.action)}</span>
                          ) : null}
                        </div>
                      </div>
                      <Badge variant="outline">{runStatusLabel(part)}</Badge>
                    </div>
                  );
                })}
              </Card>
            </PageSection>
          ) : null}

          {artifacts.length > 0 ? (
            <PageSection title="Artifacts">
              <Card className="space-y-2 p-3">
                {artifacts.map((path) => (
                  <div key={path} className="text-xs">
                    <FileRef path={path} />
                  </div>
                ))}
              </Card>
            </PageSection>
          ) : null}
        </div>

        <aside className="space-y-4">
          <PageSection title="Run Controls">
            <Card className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                {runId ? <IdChip id={runId} /> : null}
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => nav.navigate(target.entity("run", runId))}
                >
                  Open in Runs
                </Button>
              </div>
              {statusObj.supersededBy ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    nav.navigate(target.screen("pstack.studio", { run: String(statusObj.supersededBy) }))
                  }
                >
                  Open successor run ({String(statusObj.supersededBy)})
                </Button>
              ) : null}
              {!isFinishedState(statusObj) && !isFinishedState(row) && data.can("workflow.stop") && runId ? (
                <StopRunControl client={client} run={runId} onStopped={onReload} />
              ) : null}
            </Card>
          </PageSection>

          {sessions.size > 0 ? (
            <PageSection title="Sessions">
              <Card className="space-y-2 p-3">
                {Array.from(sessions, ([id, info]) => (
                  <div key={id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <StateRing state={info.end ? "done" : "running"} />
                      <IdChip id={id} short />
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => nav.navigate(target.entity("session", id))}
                    >
                      Inspect
                    </Button>
                  </div>
                ))}
              </Card>
            </PageSection>
          ) : null}

          {Array.isArray(view.steps) && view.steps.length > 0 ? (
            <Disclosure label={`Steps (${String(view.steps.length)})`}>
              <div className="space-y-1.5 text-xs">
                {view.steps.slice(0, 30).map((step: Dict) => (
                  <div key={String(step.id ?? step.key)} className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono">{String(step.key || step.label || step.action)}</span>
                    <Badge variant="outline">{String(step.status ?? "")}</Badge>
                  </div>
                ))}
              </div>
            </Disclosure>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

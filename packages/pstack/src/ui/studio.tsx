/**
 * Main Pstack Studio screen (`pstack.studio`).
 * Migrates `examples/pstack-studio/` into a trusted `@niwa-labs/niwa/ui` screen.
 */

import { useCallback, useEffect, useState, type ReactElement } from "react";
import {
  defineScreen,
  target,
  useLive,
  useNavigation,
  type ScreenComponentProps,
} from "@niwa-labs/niwa/ui";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  IdChip,
  Input,
  PageHeading,
  PageSection,
  Spinner,
  StateRing,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  formatAgo,
} from "@niwa-labs/niwa/ui-kit";

import { BennyTriageTab } from "./benny-tab.tsx";
import { RunComposer } from "./composer.tsx";
import {
  errorMessage,
  loadStudioData,
  runStatusLabel,
  runTitle,
  runWorkState,
  type StudioData,
  type StudioRunRow,
} from "./data.ts";
import { PstackDecisionCard } from "./decisions.tsx";
import { PstackRolesTab } from "./roles-tab.tsx";
import { PstackRunDetail } from "./run-detail.tsx";

export interface PstackStudioParams {
  readonly view?: "overview" | "runs" | "decisions" | "benny" | "roles";
  readonly run?: string;
  readonly report?: string;
  readonly [key: string]: unknown;
}

function RunGrid({
  rows,
  data,
  onSelect,
}: {
  readonly rows: readonly StudioRunRow[];
  readonly data: StudioData;
  readonly onSelect: (runId: string) => void;
}): ReactElement {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {rows.map((row) => {
        const needsOwner = data.needsDecision(row);
        const currentPhase = row.phases?.find((p) => p.state === "running" || p.state === "current");
        return (
          <Card key={row.run} className="space-y-2 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <StateRing state={runWorkState(row, needsOwner)} className="mt-1" />
                <div className="min-w-0">
                  <button
                    type="button"
                    className="text-left text-sm font-semibold hover:underline"
                    onClick={() => onSelect(row.run)}
                  >
                    {runTitle(row)}
                  </button>
                  <div className="text-xs text-muted-foreground">
                    {currentPhase ? currentPhase.title : row.about || row.directory || row.run}
                  </div>
                </div>
              </div>
              <Badge variant={needsOwner ? "default" : "secondary"}>
                {runStatusLabel(row, needsOwner)}
              </Badge>
            </div>

            {row.phases && row.phases.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {row.phases.map((p, idx) => (
                  <Badge
                    key={`${p.title}-${String(idx)}`}
                    variant={p.state === "current" || p.state === "running" ? "default" : "outline"}
                  >
                    {p.title}
                  </Badge>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
              <IdChip id={row.run} short />
              <span>{row.updatedAt || row.requestedAt ? formatAgo(row.updatedAt || row.requestedAt!) : ""}</span>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function PstackStudioView({ params, client }: ScreenComponentProps<PstackStudioParams>): ReactElement {
  const nav = useNavigation();
  const [activeRun, setActiveRun] = useState<string | undefined>(
    typeof params.run === "string" && params.run.length > 0 ? params.run : undefined,
  );
  const [tab, setTab] = useState<string>(params.view ?? "overview");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<StudioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setActiveRun(typeof params.run === "string" && params.run.length > 0 ? params.run : undefined);
  }, [params.run]);

  useEffect(() => {
    if (params.view) setTab(params.view);
  }, [params.view]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const loaded = await loadStudioData(client, activeRun);
      setData(loaded);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [client, activeRun]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useLive("surface", {
    onEvent: () => {
      void reload();
    },
  });

  function openRun(runId: string): void {
    setActiveRun(runId);
    nav.navigate(target.screen("pstack.studio", { run: runId }));
  }

  function closeRun(): void {
    setActiveRun(undefined);
    nav.navigate(target.screen("pstack.studio", { view: tab === "overview" ? "overview" : tab }));
  }

  const filteredRuns = (data?.runs ?? []).filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [runTitle(r), r.run, r.directory ?? "", r.about ?? ""].join(" ").toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4 p-4">
      <PageHeading
        title="Pstack Studio"
        meta={
          data
            ? `${String(data.active.length)} active · ${String(data.decisions.length)} decisions · ${String(data.bennyReports.length)} Benny reports`
            : "Delivery playbooks, decisions, and Benny triage"
        }
      >
        <Button type="button" size="sm" variant="outline" onClick={() => void reload()}>
          Refresh
        </Button>
      </PageHeading>

      {error ? <Alert>{error}</Alert> : null}
      {data?.warnings.map((w, i) => <Alert key={i}>{w}</Alert>)}

      {loading && !data ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          <span>Loading Pstack Studio…</span>
        </div>
      ) : !data ? null : activeRun ? (
        <PstackRunDetail
          client={client}
          data={data}
          onReload={() => void reload()}
          onBack={closeRun}
        />
      ) : (
        <Tabs value={tab} onValueChange={(next) => setTab(String(next))}>
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="runs">Runs ({data.runs.length})</TabsTrigger>
            <TabsTrigger value="decisions">Decisions ({data.decisions.length})</TabsTrigger>
            <TabsTrigger value="benny">Benny ({data.bennyReports.length})</TabsTrigger>
            <TabsTrigger value="roles">Roles</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4 pt-3">
            {data.decisions.length > 0 ? (
              <PageSection
                title="Decisions Needed"
                actions={
                  <Button type="button" size="xs" variant="ghost" onClick={() => setTab("decisions")}>
                    All decisions
                  </Button>
                }
              >
                <div className="space-y-3">
                  {data.decisions.slice(0, 3).map((decision) => {
                    const match = data.runs.find((r) => r.run === decision.run);
                    return (
                      <PstackDecisionCard
                        key={decision.signature}
                        client={client}
                        decision={decision}
                        runName={match ? runTitle(match) : decision.run}
                        allowed={data.can("request.answer")}
                        onResolved={() => void reload()}
                      />
                    );
                  })}
                </div>
              </PageSection>
            ) : null}

            {data.active.length > 0 ? (
              <PageSection title="Active Runs">
                <RunGrid rows={data.active.slice(0, 6)} data={data} onSelect={openRun} />
              </PageSection>
            ) : null}

            <RunComposer
              client={client}
              entry={data.entry}
              allowed={data.can("workflow.start")}
              onStarted={() => void reload()}
            />

            <PageSection
              title="Recent Runs"
              actions={
                <Button type="button" size="xs" variant="ghost" onClick={() => setTab("runs")}>
                  All runs
                </Button>
              }
            >
              {data.recent.length > 0 ? (
                <RunGrid rows={data.recent.slice(0, 6)} data={data} onSelect={openRun} />
              ) : (
                <EmptyState title="No completed runs yet">
                  <p className="text-xs text-muted-foreground">
                    Finished pstack delivery runs will appear here.
                  </p>
                </EmptyState>
              )}
            </PageSection>
          </TabsContent>

          <TabsContent value="runs" className="space-y-3 pt-3">
            <Input
              type="search"
              aria-label="Filter runs"
              placeholder="Filter by task, run id, or directory…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {filteredRuns.length > 0 ? (
              <RunGrid rows={filteredRuns} data={data} onSelect={openRun} />
            ) : (
              <EmptyState title="No matching runs" />
            )}
          </TabsContent>

          <TabsContent value="decisions" className="space-y-3 pt-3">
            {data.decisions.length > 0 ? (
              data.decisions.map((decision) => {
                const match = data.runs.find((r) => r.run === decision.run);
                return (
                  <PstackDecisionCard
                    key={decision.signature}
                    client={client}
                    decision={decision}
                    runName={match ? runTitle(match) : decision.run}
                    allowed={data.can("request.answer")}
                    onResolved={() => void reload()}
                  />
                );
              })
            ) : (
              <EmptyState title="No pending decisions">
                <p className="text-xs text-muted-foreground">
                  Pstack runs waiting on owner input will surface here.
                </p>
              </EmptyState>
            )}
          </TabsContent>

          <TabsContent value="benny" className="pt-3">
            <BennyTriageTab
              client={client}
              reports={data.bennyReports}
              highlightedReportId={typeof params.report === "string" ? params.report : undefined}
              canReport={data.can("benny.report")}
              onReload={() => void reload()}
            />
          </TabsContent>

          <TabsContent value="roles" className="pt-3">
            <PstackRolesTab roles={data.roles} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

export const PstackStudioScreen = defineScreen<PstackStudioParams>({
  id: "pstack.studio",
  title: "Pstack Studio",
  layouts: ["full", "pane"],
  component: PstackStudioView,
});

/**
 * Benny triage tab inside Pstack Studio: bug reports, triage verdicts, reproduction runs, and submission form.
 */

import { useState, type ReactElement } from "react";
import { target, useNavigation, type NiwaClient } from "@niwa-labs/niwa/ui";
import {
  Alert,
  Badge,
  Button,
  Card,
  Disclosure,
  EmptyState,
  IdChip,
  Input,
  Textarea,
  formatAgo,
} from "@niwa-labs/niwa/ui-kit";

import { cleanText, errorMessage, type StudioBennyReport } from "./data.ts";

export interface BennyTabProps {
  readonly client: NiwaClient;
  readonly reports: readonly StudioBennyReport[];
  readonly highlightedReportId?: string;
  readonly canReport: boolean;
  readonly onReload: () => void;
}

export function BennyTriageTab({
  client,
  reports,
  highlightedReportId,
  canReport,
  onReload,
}: BennyTabProps): ReactElement {
  const nav = useNavigation();
  const [reportText, setReportText] = useState("");
  const [from, setFrom] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdId, setCreatedId] = useState("");

  async function submitReport(): Promise<void> {
    const trimmed = reportText.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    setCreatedId("");
    try {
      const res = await client.call<{ id?: string }>("benny.report", {
        report: trimmed,
        ...(from.trim() ? { from: from.trim() } : {}),
        ...(source.trim() ? { source: source.trim() } : {}),
      });
      setCreatedId(res?.id ?? "submitted");
      setReportText("");
      setFrom("");
      setSource("");
      onReload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {canReport ? (
        <Card className="space-y-3 p-4">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold">Submit Report to Benny</h3>
            <p className="text-xs text-muted-foreground">
              Reports are stored as untrusted external data for Benny to triage and reproduce.
            </p>
          </div>
          <Textarea
            rows={3}
            aria-label="Issue report text"
            placeholder="Paste symptom, reproduction steps, or error trace…"
            value={reportText}
            disabled={busy}
            onChange={(e) => setReportText(e.target.value)}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              aria-label="Reporter identifier"
              placeholder="Reporter (optional)"
              value={from}
              disabled={busy}
              onChange={(e) => setFrom(e.target.value)}
            />
            <Input
              aria-label="Channel thread source"
              placeholder="Channel thread address (optional)"
              value={source}
              disabled={busy}
              onChange={(e) => setSource(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {createdId ? `Recorded report ${createdId}` : ""}
            </span>
            <Button
              type="button"
              size="sm"
              disabled={!reportText.trim() || busy}
              onClick={() => void submitReport()}
            >
              {busy ? "Submitting…" : "Send to Benny"}
            </Button>
          </div>
          {error ? <Alert>{error}</Alert> : null}
        </Card>
      ) : null}

      {reports.length === 0 ? (
        <EmptyState title="No Benny reports yet">
          <p className="text-xs text-muted-foreground">
            Submitted external issue reports and triage verdicts will appear here.
          </p>
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {reports.map((item) => {
            const highlighted = highlightedReportId === item.id;
            const repoLabel =
              item.repo.host && item.repo.path
                ? `${item.repo.host}/${item.repo.path}`
                : item.repo.path || "repository";
            return (
              <Card
                key={item.id}
                className={highlighted ? "space-y-2 border-primary p-4" : "space-y-2 p-4"}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <IdChip id={item.id} short />
                    <Badge variant={item.verdict === "bug" ? "default" : "secondary"}>
                      {item.verdict ?? "reported"}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground">{repoLabel}</span>
                    <span className="text-xs text-muted-foreground">({item.base})</span>
                  </div>
                  {item.at > 0 ? (
                    <span className="text-xs text-muted-foreground">{formatAgo(item.at)}</span>
                  ) : null}
                </div>

                {item.summary ? (
                  <p className="text-sm font-medium">{cleanText(item.summary, 280)}</p>
                ) : null}
                {item.owner ? (
                  <p className="text-xs text-muted-foreground">Owner layer: {cleanText(item.owner, 120)}</p>
                ) : null}

                <Disclosure label="Raw untrusted report text">
                  <pre className="whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-xs">
                    {item.report}
                  </pre>
                </Disclosure>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {item.from ? <Badge variant="outline">from: {cleanText(item.from, 40)}</Badge> : null}
                  {item.tracker ? <Badge variant="outline">issue: {item.tracker.id}</Badge> : null}
                  {item.triageRun ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => nav.navigate(target.screen("pstack.studio", { run: item.triageRun!.run }))}
                    >
                      Triage run
                    </Button>
                  ) : null}
                  {item.reproduceRun ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => nav.navigate(target.screen("pstack.studio", { run: item.reproduceRun!.run }))}
                    >
                      Reproduce run
                    </Button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

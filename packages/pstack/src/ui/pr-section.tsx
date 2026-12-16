/**
 * Related PR section screen (`pstack.pr`) showing verified `pstack.pr.binding` provenance.
 */

import { useCallback, useEffect, useState, type ReactElement } from "react";
import {
  defineScreen,
  target,
  useNavigation,
  type ScreenComponentProps,
} from "@niwa-labs/niwa/ui";
import {
  Alert,
  Badge,
  Button,
  Card,
  CopyValue,
  EmptyState,
  FileRef,
  IdChip,
  Spinner,
} from "@niwa-labs/niwa/ui-kit";

import { errorMessage, loadPrProvenance, type PrBindingData } from "./data.ts";

export interface PstackPrParams {
  readonly repo?: string;
  readonly number?: number | string;
  readonly head?: string;
  readonly [key: string]: unknown;
}

function PstackPrView({ params, target: activeTarget, client }: ScreenComponentProps<PstackPrParams>): ReactElement {
  const nav = useNavigation();
  const prRef =
    activeTarget?.type === "entity" && activeTarget.ref.kind === "pr" && "repo" in activeTarget.ref
      ? activeTarget.ref
      : undefined;
  const repo = typeof params.repo === "string" ? params.repo : prRef?.repo ?? "";
  const prNum =
    typeof params.number === "number"
      ? params.number
      : typeof params.number === "string" && /^\d+$/.test(params.number)
        ? Number(params.number)
        : prRef?.number;
  const headParam = typeof params.head === "string" ? params.head : undefined;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [binding, setBinding] = useState<PrBindingData | undefined>(undefined);
  const [resolvedHead, setResolvedHead] = useState<string | undefined>(headParam);

  const reload = useCallback(async () => {
    if (!repo || !prNum) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await loadPrProvenance(client, { repo, number: prNum, head: headParam });
      setBinding(res.binding);
      setResolvedHead(res.head);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [client, repo, prNum, headParam]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (!repo || !prNum) {
    return <EmptyState title="No pull request selected" />;
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">Pstack Provenance</h3>
          {binding ? <Badge variant="default">Verified binding</Badge> : <Badge variant="outline">Unbound</Badge>}
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={() => void reload()}>
          Refresh
        </Button>
      </div>

      {error ? <Alert>{error}</Alert> : null}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          <span>Checking pstack.pr.binding provenance…</span>
        </div>
      ) : !binding ? (
        <EmptyState title="No verified pstack author binding">
          <p className="text-xs text-muted-foreground">
            {resolvedHead
              ? `No unambiguous pstack.pr.bound record matches head ${resolvedHead.slice(0, 12)}.`
              : "Could not resolve the PR head commit to verify pstack provenance."}
          </p>
        </EmptyState>
      ) : (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Run:</span>
            <IdChip id={binding.run} />
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => nav.navigate(target.screen("pstack.studio", { run: binding.run }))}
            >
              Open in Pstack Studio
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Author session:</span>
            <Badge variant="secondary">{binding.author.harness}</Badge>
            <IdChip id={binding.author.id} short />
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => nav.navigate(target.entity("session", binding.author.id))}
            >
              Inspect session
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Head SHA:</span>
            <CopyValue value={binding.head} label={binding.head.slice(0, 12)} />
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Worktree branch:</span>
              <Badge variant="outline">{binding.worktree.branch}</Badge>
              <IdChip id={binding.worktree.id} short />
            </div>
            <FileRef path={binding.worktree.path} />
          </div>
        </div>
      )}
    </Card>
  );
}

export const PstackPrSectionScreen = defineScreen<PstackPrParams>({
  id: "pstack.pr",
  title: "Pstack",
  layouts: ["pane", "card", "full"],
  component: PstackPrView,
});

/**
 * Roles inspector tab for Pstack Studio (`pstack.roles`).
 */

import type { ReactElement } from "react";
import { Badge, Card, EmptyState } from "@niwa-labs/niwa/ui-kit";

import type { StudioRoleSeat, StudioRoles } from "./data.ts";

const SEAT_ROWS: readonly (readonly [keyof StudioRoles, string, string])[] = [
  ["lead", "Lead", "Routes requests, coordinates playbooks, and writes plans"],
  ["author", "Author", "Implements changes strictly inside a boxed worktree"],
  ["reviewer", "Reviewer", "Audits code changes and checks merge readiness"],
  ["verifier", "Verifier", "Independently attests verdicts on a separate harness from author"],
  ["judge", "Judge", "Evaluates blind variants during eval runs"],
];

export function PstackRolesTab({ roles }: { readonly roles: StudioRoles | null }): ReactElement {
  if (!roles) {
    return (
      <EmptyState title="Roles unavailable">
        <p className="text-xs text-muted-foreground">
          Caller lacks pstack.roles access or the host has not returned role bindings.
        </p>
      </EmptyState>
    );
  }

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {SEAT_ROWS.map(([key, title, description]) => {
        const seat = roles[key] as StudioRoleSeat | undefined;
        if (!seat) return null;
        return (
          <Card key={key} className="space-y-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{title}</h3>
              <div className="flex items-center gap-1.5">
                <Badge variant="secondary">{seat.harness}</Badge>
                {seat.box ? <Badge variant="default">boxed</Badge> : null}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{description}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {seat.vendor ? <Badge variant="outline">vendor: {seat.vendor}</Badge> : null}
              {seat.model ? <Badge variant="outline">model: {seat.model}</Badge> : null}
              {seat.effort ? <Badge variant="outline">effort: {seat.effort}</Badge> : null}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

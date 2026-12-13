/** @jsxRuntime classic */
import * as React from "react";
import type { ReactNode } from "react";
export type DecisionTarget =
  | { domain: "pstack"; run: string; request: string; digest: string }
  | { domain: "continuity"; signal: string; rev: number }
  | { domain: "memory-review"; dream: string; rev: number; digest: string; ops: string[] };
export function DecisionList({ children }: { children: ReactNode }) {
  return <div className="decisions">{children}</div>;
}
export function DecisionCard({
  target,
  title,
  detail,
  meta,
  children,
}: {
  target: DecisionTarget;
  title: string;
  detail?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="card" data-domain={target.domain}>
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {meta && <small>{meta}</small>}
      {children}
    </article>
  );
}

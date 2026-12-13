/** @jsxRuntime classic */
import * as React from "react";
import { cleanText } from "./text";
import { Icon, Chip, type Tone } from "./visual";
export type DecisionTarget =
  | { domain: "pstack"; run: string; request: string; digest: string }
  | { domain: "continuity"; signal: string; rev: number }
  | { domain: "memory-review"; dream: string; rev: number; digest: string; ops: string[] };
export function DecisionList({ children }: { children: React.ReactNode }) {
  return <div className="decisions">{children}</div>;
}
export function DecisionCard({
  target,
  title,
  detail,
  meta,
  icon = "question",
  color = "amber",
  tag,
  children,
}: {
  target: DecisionTarget;
  title: string;
  detail?: React.ReactNode;
  meta?: React.ReactNode;
  icon?: string;
  color?: Tone;
  tag?: React.ReactNode;
  children: React.ReactNode;
}) {
  const review = target.domain === "memory-review";
  return (
    <article
      className={"card surface " + color + (review ? " review" : " alertcard")}
      data-domain={target.domain}
    >
      {!review && (
        <span className="emblem">
          <Icon name={icon} size={20} />
        </span>
      )}
      <div className="cardbody">
        {review ? (
          <Chip icon={icon} color={color}>
            {cleanText(title)}
          </Chip>
        ) : (
          <>
            <div className="tags">{tag}</div>
            <h3 className="clamp">{cleanText(title, 120)}</h3>
          </>
        )}
        {detail && <p className="clamp">{cleanText(detail, 300)}</p>}
        {meta && <small className="clamp">{cleanText(meta, 130)}</small>}
        {children}
      </div>
    </article>
  );
}

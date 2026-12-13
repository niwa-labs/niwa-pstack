/** @jsxRuntime classic */
import * as React from "react";
import { useState, type ReactNode } from "react";
import { err, go } from "./bridge";
import { InlineError } from "./states";
export function WorkList({ children }: { children: ReactNode }) {
  return <div className="worklist">{children}</div>;
}
export function WorkRow({
  title,
  detail,
  meta,
  path,
  status,
  children,
}: {
  title: string;
  detail?: ReactNode;
  meta?: ReactNode;
  path?: string;
  status?: string;
  children?: ReactNode;
}) {
  const body = (
    <>
      <span className="grow">
        <strong>{title}</strong>
        {detail && <span className="detail">{detail}</span>}
        {meta && <small>{meta}</small>}
      </span>
      {status && <span className="status">{status}</span>}
      {path && (
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
          <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )}
    </>
  );
  return (
    <div className="row">
      {path ? (
        <button className="rowbody" onClick={() => go(path)}>
          {body}
        </button>
      ) : (
        <div className="rowbody">{body}</div>
      )}
      {children}
    </div>
  );
}
export function EvidenceDisclosure({ label, load }: { label: string; load: () => Promise<ReactNode> }) {
  const [body, set] = useState<ReactNode>(),
    [error, fail] = useState("");
  async function read() {
    fail("");
    try {
      set(await load());
    } catch (e) {
      fail(err(e));
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !body) void read();
      }}
    >
      <summary>{label}</summary>
      <InlineError error={error} retry={read} />
      {body || (!error && "Читаю источник…")}
    </details>
  );
}

/** @jsxRuntime classic */
import * as React from "react";
import { useState, type ReactNode } from "react";
import { err, go } from "./bridge";
import { cleanText, rawText, technical } from "./text";
import { Status } from "./visual";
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
        <strong className="clamp">{cleanText(title, 105)}</strong>
        {detail && <span className="detail clamp">{cleanText(detail)}</span>}
        {meta && <small>{cleanText(meta)}</small>}
      </span>
      {status && <Status value={status} />}
      {path && (
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
          <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )}
    </>
  );
  return (
    <div className="row surface">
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

export function RawDisclosure({
  value,
  caption = "Исходная запись",
  limit = 180,
}: {
  value: unknown;
  caption?: string;
  limit?: number;
}) {
  if (!technical(value) && rawText(value).length <= limit) return null;
  return (
    <EvidenceDisclosure
      label={caption}
      load={async () => <pre className="raw">{rawText(value)}</pre>}
    />
  );
}

/** @jsxRuntime classic */
import * as React from "react";
import type { ReactNode } from "react";
import { go, time, preview } from "./bridge";
import { InlineError, StaleBanner } from "./states";
import css from "./tokens-inline";
export function Freshness({ at }: { at: number }) {
  return <small className="fresh">{at ? "Обновлено в " + time(at) : "Подключение…"}</small>;
}
export function PageFrame({
  title,
  back,
  children,
  wide,
  snapshot,
  nav,
}: {
  title: string;
  back?: string;
  children: ReactNode;
  wide?: boolean;
  snapshot: { at: number; error: string; stale: boolean; reload: () => void };
  nav?: ReactNode;
}) {
  return (
    <main className={"vis" + (wide ? " wide" : "")}>
      <style>{css}</style>
      {back && (
        <button className="link" onClick={() => go(back)}>
          ← К обзору
        </button>
      )}
      <header className="bar">
        <h1>{title}</h1>
        <div className="actions">
          {preview && <small>Предпросмотр</small>}
          <Freshness at={snapshot.at} />
          {nav}
        </div>
      </header>
      {snapshot.stale && <StaleBanner reload={snapshot.reload} />}
      <InlineError error={snapshot.error} retry={snapshot.reload} />
      {children}
    </main>
  );
}
export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <div className="bar">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

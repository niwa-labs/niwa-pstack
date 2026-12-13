/** @jsxRuntime classic */
import { cleanText } from "./text";
import * as React from "react";
import type { ReactNode } from "react";
export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function InlineError({ error, retry }: { error?: string; retry?: () => void }) {
  return error ? (
    <div role="alert" className="error">
      {cleanText(error)}{" "}
      {retry && (
        <button type="button" className="link" onClick={retry}>
          Повторить
        </button>
      )}
    </div>
  ) : null;
}
export function PendingReceipt({ children }: { children: ReactNode }) {
  return (
    <p role="status" aria-busy="true">
      {children}
    </p>
  );
}
export function StaleBanner({ reload }: { reload: () => void }) {
  return (
    <div className="stale" role="status">
      Есть изменения{" "}
      <button className="link" onClick={reload}>
        Обновить
      </button>
    </div>
  );
}

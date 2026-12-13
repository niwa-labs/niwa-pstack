/** @jsxRuntime classic */
import { cleanText } from "./text";
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { call, err, host, key, preview } from "./bridge";
import { InlineError, PendingReceipt } from "./states";
type Target = { source: string; label: string; canMessage: boolean; messageRev: number };
type Receipt = {
  id: string;
  source: string;
  status: "queued" | "possibly-sent" | "accepted" | "not-sent";
  reason?: string;
};
export function SessionMessage({
  session,
  label,
  canMessage = true,
  expected,
}: {
  session: string;
  label: string;
  canMessage?: boolean;
  expected?: string;
}) {
  const [target, set] = useState<Target>(),
    [open, show] = useState(preview === "editing"),
    [text, write] = useState(preview === "editing" ? "Уточни, пожалуйста, результат проверки." : "");
  const [receipt, save] = useState<Receipt>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [changed, flag] = useState(false);
  const lock = useRef(false);
  async function resolve() {
    const t = await call<Target>("session.message.target", { session });
    if (
      !t.canMessage ||
      !t.source ||
      !Number.isSafeInteger(t.messageRev) ||
      (expected && t.source !== expected)
    )
      throw Error("Этот адресат больше недоступен.");
    return t;
  }
  useEffect(() => {
    let active = true;
    set(undefined);
    if (canMessage && session)
      resolve().then(
        (t) => {
          if (active) set(t);
        },
        () => {},
      );
    return () => {
      active = false;
    };
  }, [session, expected, canMessage]);
  useEffect(() => {
    if (receipt?.status !== "queued") return;
    let active = true,
      timer = 0;
    const check = async () => {
      try {
        const r = await call<Receipt>("session.message.status", { id: receipt.id });
        if (!active) return;
        if (r.source !== receipt.source) throw Error("Адресат изменился");
        if (r.status === "queued") timer = window.setTimeout(check, 1400);
        else {
          save(r);
          if (r.status === "accepted") write("");
        }
      } catch {
        if (active) save({ ...receipt, status: "possibly-sent" });
      }
    };
    timer = window.setTimeout(check, 900);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [receipt]);
  if (!target || !canMessage) return null;
  const blocked = busy || receipt?.status === "queued" || receipt?.status === "possibly-sent";
  async function send() {
    if (!target || !text.trim() || blocked || lock.current || changed) return;
    lock.current = true;
    wait(true);
    fail("");
    let sent = false;
    try {
      const fresh = await resolve();
      if (
        fresh.source !== target.source ||
        fresh.messageRev !== target.messageRev ||
        fresh.label !== target.label
      ) {
        flag(true);
        return;
      }
      const input = {
        source: target.source,
        messageRev: target.messageRev,
        key: key(),
        text: text.trim(),
      };
      sent = true;
      const r = await call<Receipt>("session.message.send", input);
      if (
        r.source !== target.source ||
        !r.id ||
        !["accepted", "queued", "not-sent", "possibly-sent"].includes(r.status)
      )
        throw Error("Нет подтверждения");
      save(r);
      if (r.status === "accepted") write("");
    } catch (e) {
      if (sent) save({ source: target.source, id: "", status: "possibly-sent" });
      else fail(err(e));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  async function review() {
    try {
      const t = await resolve();
      if (t.source !== target?.source) throw Error("Сессия сменилась. Откройте её заново.");
      set(t);
      flag(false);
      fail("");
      show(true);
      save(undefined);
    } catch (e) {
      fail(err(e));
    }
  }
  return (
    <div data-protect={open || blocked || !!text}>
      {!open ? (
        <button className="link" onClick={review}>
          Дописать
        </button>
      ) : (
        <>
          <small>
            Адресат · {cleanText(label, 42)} · {cleanText(target.label, 42)} · {cleanText(session, 32)}
          </small>
          <textarea
            rows={3}
            aria-label="Сообщение в сессию"
            value={text}
            disabled={blocked}
            maxLength={4000}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void send();
              }
            }}
          />
          {changed ? (
            <button onClick={review}>Перечитать адресата перед отправкой</button>
          ) : (
            <div className="actions">
              <button className="primary" disabled={!text.trim() || blocked} onClick={send}>
                Отправить
              </button>
              <button disabled={blocked} onClick={() => show(false)}>
                Свернуть
              </button>
            </div>
          )}
        </>
      )}
      <InlineError error={error} />
      {receipt?.status === "queued" && <PendingReceipt>Ожидаем подтверждения…</PendingReceipt>}
      {receipt?.status === "possibly-sent" && (
        <p role="status">
          Доставка не подтверждена.{" "}
          {host && (
            <button className="link" onClick={() => host?.ui.openSession(session)}>
              Проверить историю
            </button>
          )}
        </p>
      )}
      {receipt?.status === "accepted" && <small role="status">Принято хостом</small>}
      {receipt?.status === "not-sent" && <InlineError error={receipt.reason || "Не отправлено"} />}
    </div>
  );
}

/** @jsxRuntime classic */
import * as React from "react";
import { go, time } from "./bridge";
import { InlineError, StaleBanner } from "./states";
import { Icon, Status } from "./visual";
import { cleanText } from "./text";
import css from "./tokens-inline";
const tabs = {
  rin: [
    ["", "Сейчас", "pulse"],
    ["lines", "Линии", "stack"],
    ["dreams", "Сон", "moon"],
    ["history", "История", "history"],
  ],
  pstack: [
    ["", "Обзор", "grid"],
    ["decisions", "Решения", "decision"],
    ["runs", "Запуски", "play"],
  ],
};
export function Freshness({ at }: { at: number }) {
  return <small className="fresh">{at ? "Обновлено в " + time(at) : "Подключение…"}</small>;
}
export function PageFrame({
  app,
  page,
  title,
  snapshot,
  health,
  children,
}: {
  app: keyof typeof tabs;
  page: string;
  title: string;
  children: React.ReactNode;
  snapshot: { at: number; error: string; stale: boolean; reload: () => void };
  health?: string;
}) {
  const active =
    page === "run"
      ? "runs"
      : ["w", "c"].includes(page)
        ? "lines"
        : page === "changes"
          ? "history"
          : page === "s" || page === "attention"
            ? ""
            : page;
  const monitoring = snapshot.error ? "offline" : health;
  return (
    <main className="vis">
      <style>{css}</style>
      <header className="top">
        <div className="brand">
          <span className="brandIcon">
            <Icon name={app === "rin" ? "spark" : "stack"} size={21} />
          </span>
          {app === "rin" ? "Рин" : "pstack"}
        </div>
        <nav aria-label="Разделы">
          {tabs[app].map(([route, text, icon]) => (
            <button
              key={text}
              aria-current={route === active ? "page" : undefined}
              onClick={() => go("/" + route)}
            >
              <Icon name={icon} />
              {text}
            </button>
          ))}
        </nav>
        <div className="presence">
          {app === "rin" && monitoring && (
            <Status
              value={
                monitoring === "ok"
                  ? "Наблюдаю"
                  : monitoring === "offline"
                    ? "Нет связи"
                    : monitoring === "syncing"
                      ? "Обновление"
                      : "Частичный охват"
              }
              color={monitoring === "ok" ? "green" : monitoring === "offline" ? "red" : "amber"}
            />
          )}
          <Freshness at={snapshot.at} />
        </div>
      </header>
      <h1 className={"clamp " + (!page ? "sr" : "")}>{cleanText(title, 130, "Обзор")}</h1>
      {snapshot.stale && <StaleBanner reload={snapshot.reload} />}
      <InlineError error={snapshot.error} retry={snapshot.reload} />
      {children}
    </main>
  );
}
const icons: Record<string, string> = {
  Сессии: "terminal",
  Связанное: "link",
  Внимание: "bell",
  Изменения: "history",
  Капсулы: "capsule",
  "В работе": "stack",
  "Состояние наблюдения": "pulse",
  "Ход работы": "branch",
  Итог: "decision",
  Артефакты: "file",
  Запуск: "play",
  "Нужно ваше решение": "question",
  Недавние: "history",
  "Что нужно сделать?": "edit",
  "Изменения памяти": "moon",
  "Недоступные предложения": "lock",
  "Решения и альтернативы": "decision",
  "Когда вернуться": "return",
  Хронология: "history",
};
export function Section({
  title,
  aside,
  children,
  icon,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  icon?: string;
}) {
  return (
    <section className="section">
      <div className="bar sectionhead">
        <h2>
          <Icon name={icon || icons[title] || "stack"} size={18} />
          <span className="clamp">{cleanText(title, 95)}</span>
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** @jsxRuntime classic */
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import "./preview";
import {
  call,
  err,
  go,
  host,
  preview,
  date,
  pathId,
  useSnapshot,
  useRoute,
  type Dict,
} from "./shared/visibility/bridge";
import { PageFrame, Section } from "./shared/visibility/layout";

import { DecisionList } from "./shared/visibility/decisions";

import { EmptyState, InlineError } from "./shared/visibility/states";
import { load, title, status, finished, inspect, type Data } from "./host";
import { Composer } from "./composer";
import { RequestBody } from "./request";
const phases: Record<string, string> = {
  Route: "Выбор маршрута",
  Run: "Выполнение",
  Confirm: "Согласование",
  Reframe: "Уточнение",
  Plan: "Планирование",
  Review: "Ревью",
  Verify: "Проверка",
  Research: "Исследование",
  Implement: "Реализация",
  Report: "Отчёт",
};
const label = (p: Dict) => phases[p.title] || p.title || p.label;
import { Tile, Status, Chip, Icon, SessionPanel, Project, tone } from "./shared/visibility/visual";
import { cleanText } from "./shared/visibility/text";
import { RawDisclosure } from "./shared/visibility/rows";
function Runs({ rows, data }: { rows: Dict[]; data: Data }) {
  return (
    <div className="tiles">
      {rows.map((r) => {
        const phase = r.phases?.find((p: Dict) => ["running", "current"].includes(p.state));
        const state = status(r, data.needs(r));
        return (
          <Tile
            key={r.run}
            item={r}
            title={title(r)}
            summary={phase ? label(phase) : r.about}
            status={state}
            path={"/run/" + pathId(r.run)}
            at={r.updatedAt || r.requestedAt}
          >
            {r.phases?.length ? (
              <span className="segments" aria-label="Этапы запуска">
                {r.phases.map((p: Dict, i: number) => (
                  <span
                    className={p.state === "ahead" || p.state === "pending" ? "gray" : tone(status(p))}
                    title={cleanText(label(p)) + " · " + cleanText(status(p))}
                    key={i}
                  />
                ))}
              </span>
            ) : (
              <Chip icon="branch">Запуск</Chip>
            )}
          </Tile>
        );
      })}
    </div>
  );
}
function Stop({ run, reload }: { run: string; reload: () => void }) {
  const [confirm, show] = useState(false),
    [note, set] = useState(""),
    [error, fail] = useState("");
  const locked = useRef(false);
  async function stop() {
    if (locked.current) return;
    locked.current = true;
    try {
      const view = await inspect(run);
      if (!finished(view.status)) await call("workflow.stop", { run });
      set("Проверяем состояние запуска");
      reload();
    } catch (e) {
      fail("Проверьте состояние запуска. " + err(e));
    }
  }
  return note ? (
    <p>{note}</p>
  ) : error ? (
    <InlineError error={error} retry={reload} />
  ) : confirm ? (
    <div data-protect="true">
      <p>Остановить выполнение {cleanText(run, 30)}? Незавершённые этапы могут прерваться.</p>
      <div className="actions">
        <button onClick={stop}>Да, остановить</button>
        <button onClick={() => show(false)}>Отмена</button>
      </div>
    </div>
  ) : (
    <button className="link" onClick={() => show(true)}>
      Остановить запуск
    </button>
  );
}
function artifacts(value: unknown, out: string[] = []) {
  if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      if (k === "artifact" || k === "artifacts") {
        for (const f of Array.isArray(v) ? v : [v]) {
          const name = typeof f === "string" ? f : f?.path || f?.title || f?.id;
          if (typeof name === "string") out.push(name);
        }
      } else artifacts(v, out);
    }
  return Array.from(new Set(out));
}
function Detail({
  data,
  reload,
  questions,
}: {
  data: Data;
  reload: () => void;
  questions: React.ReactNode;
}) {
  const d = data.view!,
    r = data.row!,
    s = d.status || {},
    result = s.outcome?.result,
    body = result?.status === "ran" ? result.result : result;
  const summary = [
    s.outcome?.error?.message,
    body?.summary,
    body?.reason,
    body?.answer,
    body?.task,
    body,
    s.reason,
    s.waiting,
  ].find((x) => typeof x === "string");
  const files = artifacts(result),
    seats = new Map<string, Dict>((d.sessions || []).map((x: Dict) => [x.id, x]));
  for (const step of d.steps || [])
    if (step.session && !seats.has(step.session))
      seats.set(step.session, { id: step.session, end: step.sessionEndRecord });
  const parts = d.phases?.length ? d.phases : d.steps || [];
  const goal = [s.invocation?.args?.request, d.invocation?.args?.request, r.about].find(
    (x) => typeof x === "string" && x !== title(r),
  );
  return (
    <div className="board">
      <div>
        <div className="surface panel lead">
          <div className="bar">
            <Project item={r} />
            <Status value={status(r, data.needs(r))} />
          </div>
          {goal && <p className="clamp">{cleanText(goal, 260)}</p>}
          <RawDisclosure value={title(r)} caption="Исходная задача" />
          <RawDisclosure value={goal} />
          {summary && (
            <>
              <h3>
                <Icon name="decision" />
                {finished(s) ? "Итог" : "Сейчас"}
              </h3>
              <p className="clamp">{cleanText(summary)}</p>
              <RawDisclosure value={summary} caption="Полный результат" />
            </>
          )}
        </div>
        {questions}
        {!!parts.length && (
          <Section title="Ход работы">
            <div className="surface timeline">
              {parts.map((p: Dict, i: number) => {
                const text = status(p),
                  color = ["pending", "ahead"].includes(p.state) ? "gray" : tone(text);
                return (
                  <div key={i} className="moment">
                    <span className={"marker " + color}>
                      <Icon
                        name={
                          color === "green"
                            ? "check"
                            : color === "red"
                              ? "cross"
                              : color === "blue"
                                ? "play"
                                : "clock"
                        }
                      />
                    </span>
                    <div className="bar">
                      <strong className="clamp">
                        {cleanText(label(p) || p.key, 85, "Этап " + (i + 1))}
                      </strong>
                      <Status value={text} color={color} />
                    </div>
                    {p.detail && <span className="detail clamp">{cleanText(p.detail)}</span>}
                    <RawDisclosure value={p.detail} />
                  </div>
                );
              })}
            </div>
          </Section>
        )}
        {!!files.length && (
          <Section title="Артефакты">
            <div className="surface panel refs">
              {files.map((f) => (
                <div key={f}>
                  <Chip icon="file">{cleanText(f.split(/[\\/]/).at(-1), 60)}</Chip>
                  <RawDisclosure value={f} />
                </div>
              ))}
            </div>
          </Section>
        )}
      </div>
      <aside>
        {!!seats.size && (
          <Section title="Сессии">
            <div className="surface panel">
              {Array.from(seats, ([id, x]) => (
                <SessionPanel
                  key={id}
                  session={id}
                  item={x}
                  enabled={!x.end && x.canMessage !== false}
                />
              ))}
            </div>
          </Section>
        )}
        <Section title="Запуск">
          <div className="surface panel stack">
            <div className="tags">
              <Chip icon="branch">{cleanText(r.run, 35)}</Chip>
              <Chip icon="clock">{date(r.requestedAt)}</Chip>
            </div>
            <Project item={r} />
            {s.supersededBy && (
              <button className="link" onClick={() => go("/run/" + pathId(s.supersededBy))}>
                Связанный запуск
              </button>
            )}
            {!finished(s) && !finished(r) && data.can("workflow.stop") && (
              <Stop run={r.run} reload={reload} />
            )}
          </div>
        </Section>
      </aside>
    </div>
  );
}
function Screen({ page, id }: { page: string; id: string }) {
  const events =
    page === "run"
      ? ["workflow.*", "request.*", "session.*", "pstack.*"]
      : ["workflow.*", "request.*", "pstack.*"];
  const snap = useSnapshot(() => load(page, id), events);
  const d = snap.data,
    [query, search] = useState("");
  const heading =
    page === "run" && d?.row
      ? title(d.row)
      : page === "decisions"
        ? "Решения"
        : page === "runs"
          ? "Все запуски"
          : "pstack";
  const questions = d?.decisions.slice(0, page ? undefined : 3) ?? [];
  const rows =
    d?.runs.filter((r) =>
      [title(r), r.directory].join(" ").toLowerCase().includes(query.toLowerCase()),
    ) ?? [];
  const decisions = d && !!questions.length && page !== "runs" && (
    <Section
      title="Нужно ваше решение"
      aside={
        !page && (
          <button className="link" onClick={() => go("/decisions")}>
            Все решения
          </button>
        )
      }
    >
      <DecisionList>
        {questions.map((q) => (
          <RequestBody
            key={q.signature}
            question={q}
            allowed={d.can("request.answer") && !snap.error}
            name={title(d.runs.find((r) => r.run === q.run)!)}
            reload={snap.reload}
          />
        ))}
      </DecisionList>
    </Section>
  );
  return (
    <PageFrame app="pstack" page={page} title={heading} snapshot={snap}>
      {d && (
        <>
          {d.warnings.map((w, i) => (
            <InlineError key={i} error={w} retry={snap.reload} />
          ))}
          {page !== "run" && decisions}
          {page === "decisions" && !questions.length && <EmptyState>Открытых вопросов нет</EmptyState>}
          {page === "runs" && (
            <Section title="История">
              <input
                type="search"
                aria-label="Поиск запусков"
                placeholder="Задача или проект"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <Runs rows={rows} data={d} />
              {!rows.length && <EmptyState>Запусков не найдено</EmptyState>}
            </Section>
          )}
          {page === "run" && <Detail data={d} reload={snap.reload} questions={decisions} />}
          {!page && (
            <>
              {!!d.active.length && (
                <Section title="В работе">
                  <Runs rows={d.active.slice(0, 5)} data={d} />
                </Section>
              )}
              <Composer
                installed={d.installed}
                allowed={d.can("workflow.start") && !snap.error}
                reload={snap.reload}
              />
              <Section
                title="Недавние"
                aside={
                  <button className="link" onClick={() => go("/runs")}>
                    Все запуски
                  </button>
                }
              >
                {d.recent.length ? (
                  <Runs rows={d.recent.slice(0, 5)} data={d} />
                ) : (
                  <EmptyState>Здесь появятся результаты завершённых задач.</EmptyState>
                )}
              </Section>
            </>
          )}
        </>
      )}
    </PageFrame>
  );
}
export default function App() {
  const { page, id, path } = useRoute();
  const valid = ["", "runs", "decisions"].includes(page) || (page === "run" && !!id);
  useEffect(() => {
    if (!valid) go("/");
  }, [valid]);
  const edit = preview === "editing" && !page && !location.hash;
  return (
    <Screen
      key={path}
      page={
        edit
          ? "run"
          : preview === "dream-review" && !page && !location.hash
            ? "decisions"
            : valid
              ? page
              : ""
      }
      id={edit ? "run0" : id}
    />
  );
}

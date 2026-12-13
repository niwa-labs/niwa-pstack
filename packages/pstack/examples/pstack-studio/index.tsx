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
import { WorkList, WorkRow } from "./shared/visibility/rows";
import { DecisionList } from "./shared/visibility/decisions";
import { SessionMessage } from "./shared/visibility/session-message";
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
function Runs({ rows, data }: { rows: Dict[]; data: Data }) {
  return (
    <WorkList>
      {rows.map((r) => {
        const phase = r.phases?.find((p: Dict) => ["running", "current"].includes(p.state));
        return (
          <WorkRow
            key={r.run}
            title={title(r)}
            detail={phase ? label(phase) : typeof r.about === "string" ? r.about : undefined}
            meta={[r.directory?.split("/").filter(Boolean).at(-1), date(r.requestedAt)]
              .filter(Boolean)
              .join(" · ")}
            status={status(r, data.needs(r))}
            path={"/run/" + pathId(r.run)}
          />
        );
      })}
    </WorkList>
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
      <p>Остановить выполнение {run}? Незавершённые этапы могут прерваться.</p>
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
function Detail({ data, reload }: { data: Data; reload: () => void }) {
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
    <>
      {goal && <p>{goal}</p>}
      {summary && (
        <Section title={finished(s) ? "Итог" : "Сейчас"}>
          <p>{summary}</p>
        </Section>
      )}
      {!!parts.length && (
        <Section title="Ход работы">
          <WorkList>
            {parts.map((p: Dict, i: number) => (
              <WorkRow key={i} title={label(p) || p.key} detail={p.detail} status={status(p)} />
            ))}
          </WorkList>
        </Section>
      )}
      {!!files.length && (
        <Section title="Артефакты">
          {files.map((f) => (
            <p key={f}>{f}</p>
          ))}
        </Section>
      )}
      {!!seats.size && (
        <Section title="Сессии">
          {Array.from(seats, ([id, x]) => (
            <div key={id}>
              <button className="link" onClick={() => host?.ui.openSession(id)}>
                {x.ref || id}
              </button>
              {!x.end && <SessionMessage key={id} session={id} label={title(r)} />}
            </div>
          ))}
        </Section>
      )}
      <Section title="Запуск">
        <small>
          {r.run} · {r.directory}
        </small>
        {s.supersededBy && (
          <button className="link" onClick={() => go("/run/" + pathId(s.supersededBy))}>
            Связанный запуск
          </button>
        )}
        {!finished(s) && !finished(r) && data.can("workflow.stop") && (
          <Stop run={r.run} reload={reload} />
        )}
      </Section>
    </>
  );
}
function Screen({ page, id }: { page: string; id: string }) {
  const snap = useSnapshot(() => load(page, id), ["workflow.*", "request.*", "session.*", "pstack.*"]);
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
  return (
    <PageFrame title={heading} snapshot={snap} back={page ? "/" : undefined}>
      {d && (
        <>
          {d.warnings.map((w, i) => (
            <InlineError key={i} error={w} retry={snap.reload} />
          ))}
          {d.row && (
            <p>
              {status(d.row, d.needs(d.row))} · {date(d.row.requestedAt)}
            </p>
          )}
          {!!questions.length && page !== "runs" && (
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
          )}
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
          {page === "run" && <Detail data={d} reload={snap.reload} />}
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

/** @jsxRuntime classic */
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { call, err, go, host, pathId } from "./shared/visibility/bridge";
import { Icon } from "./shared/visibility/visual";
import { cleanText } from "./shared/visibility/text";
import { Section } from "./shared/visibility/layout";
import { InlineError, PendingReceipt } from "./shared/visibility/states";
import { entry, type Entry } from "./host";
import { listRoots, resolveRoot, rememberRoot, type Catalog, type Root } from "./projects";
const prompts = [
  ["Исправить ошибку", "Разберись, почему …, исправь и проверь результат."],
  ["Спроектировать функцию", "Продумай …, сравни варианты и предложи план."],
  ["Проверить изменения", "Проверь изменения …, найди риски и недостающие тесты."],
  ["Изучить код", "Объясни, как работает …, со ссылками на код."],
];
export function Composer({
  installed,
  allowed,
  reload,
}: {
  installed?: Entry;
  allowed: boolean;
  reload: () => void;
}) {
  const props = installed?.schema.properties ?? {};
  const [catalog, setCatalog] = useState<Catalog>();
  const [attempt, retry] = useState(0);
  const [projectsError, report] = useState("");
  const [task, write] = useState("");
  const project = catalog?.selected;
  const preference = useRef<Root | null | undefined>(undefined);
  const [dry, dryRun] = useState(props.dryRun?.default === true),
    [confirm, ask] = useState(props.confirm?.default === true);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [unknown, lost] = useState(false),
    [run, started] = useState("");
  const [dirty, edit] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null),
    settings = useRef<HTMLDetailsElement>(null),
    lock = useRef(false);
  useEffect(() => {
    let active = true;
    let timer = 0;
    setCatalog(undefined);
    report("");
    listRoots(preference.current).then(
      (result) => {
        if (!active) return;
        if (result.selected) preference.current = result.selected;
        else if (preference.current) preference.current = null;
        setCatalog(result);
      },
      () => {
        if (active) report("Реестр проектов Niwa недоступен. Проверьте подключение и доступ к Git.");
      },
    );
    const stop = host?.records?.on({ types: ["git.root.*"] }, () => {
      if (!timer) timer = window.setTimeout(() => retry((n) => n + 1), 300);
    });
    return () => {
      active = false;
      clearTimeout(timer);
      stop?.();
    };
  }, [attempt]);
  function select(next: Root) {
    if (!catalog || busy || unknown || next === project) return;
    preference.current = next;
    setCatalog({ ...catalog, selected: next });
    fail("");
    rememberRoot(next.id).catch(() =>
      fail("Не удалось запомнить выбор. В этой вкладке проект выбран."),
    );
  }
  function insert(t: string) {
    write(t);
    requestAnimationFrame(() => {
      const el = input.current;
      if (el) {
        el.focus();
        el.setSelectionRange(t.indexOf("…"), t.indexOf("…") + 1);
      }
    });
  }
  const valid =
    !!project && !!task.trim() && !task.includes("…") && !!installed && allowed && !unknown && !busy;
  async function launch() {
    if (!valid || !installed || !project || lock.current) return;

    lock.current = true;
    wait(true);
    fail("");
    started("");
    let sent = false;
    try {
      const current = await entry();
      if (current.id !== installed.id || current.version !== installed.version)
        throw Error("Версия изменилась. Обновите страницу перед запуском.");
      const request = task.trim();
      if (
        request.length < (props.request.minLength ?? 1) ||
        request.length > (props.request.maxLength ?? 4000)
      )
        throw Error("Проверьте длину описания задачи.");
      let destination;
      try {
        destination = await resolveRoot(project);
      } catch {
        preference.current = null;
        retry((n) => n + 1);
        fail("Niwa не подтвердила выбранный проект. Проверьте регистрацию и выберите проект заново.");
        return;
      }
      const { repo, worktrees, base } = destination;
      const args: Record<string, unknown> = { request, repo, worktrees };
      if (props.base) args.base = base;
      if (props.dryRun?.type === "boolean") args.dryRun = dry;
      if (props.confirm?.type === "boolean") args.confirm = confirm;
      sent = true;
      const r = await call("workflow.start", {
        id: installed.id,
        version: installed.version,
        directory: repo.local,
        args,
        label: request.replace(/\s+/g, " ").slice(0, 70),
        wait: false,
      });
      if (!r.run) throw Error("Нет подтверждения");
      sent = false;
      started(r.run);
      write("");
      edit(false);
      if (settings.current) settings.current.open = false;
      reload();
      void rememberRoot(project.id).catch(() => fail("Задача запущена. Проект не сохранён."));
    } catch (e: any) {
      if (sent && !(e.status >= 400 && e.status < 500)) lost(true);
      else fail(err(e));
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  return (
    <Section title="Что нужно сделать?">
      <div className="compose" data-protect={!!task || dirty || busy || unknown}>
        <div className="projectbar">
          {projectsError ? (
            <InlineError error={projectsError} retry={() => retry((n) => n + 1)} />
          ) : !catalog ? (
            <PendingReceipt>Читаю реестр проектов…</PendingReceipt>
          ) : catalog.roots.length ? (
            <>
              <div className="actions repos" role="group" aria-label="Проект">
                {catalog.roots.map((p) => {
                  const selected = project === p;

                  return (
                    <button
                      type="button"
                      className="repo"
                      key={p.id}
                      aria-pressed={selected}
                      title={cleanText(
                        (p.remote ? p.remote.host + "/" + p.remote.path : "локальный репозиторий") +
                          " · " +
                          p.base,
                      )}
                      disabled={busy || unknown}
                      onClick={() => select(p)}
                    >
                      <Icon name="repo" />
                      <span>{cleanText(p.name, 48)}</span>
                      {selected && <Icon name="check" />}
                    </button>
                  );
                })}
              </div>
              <small className="repoInfo" aria-live="polite">
                <Icon name="branch" />
                {project ? (
                  <span>
                    {project.remote ? (
                      <>
                        {cleanText(project.remote.host, 64)}/{cleanText(project.remote.path, 95)}{" "}
                      </>
                    ) : (
                      <>локальный репозиторий </>
                    )}
                    <span style={{ display: "inline-block", maxWidth: "100%" }}>
                      · ветка {cleanText(project.base, 60)}
                    </span>
                  </span>
                ) : (
                  "Выберите зарегистрированный проект"
                )}
              </small>
            </>
          ) : (
            <div className="bar">
              <small>
                В Niwa пока нет проектов. Попросите агента зарегистрировать репозиторий через
                git.root.register или добавьте его в git.roots в host.ts.
              </small>
              <button type="button" className="link" onClick={() => retry((n) => n + 1)}>
                Обновить
              </button>
            </div>
          )}
        </div>
        <textarea
          ref={input}
          rows={2}
          className="task"
          aria-label="Что нужно сделать?"
          placeholder="Опишите задачу и ожидаемый результат"
          value={task}
          disabled={busy || unknown}
          maxLength={props.request?.maxLength ?? 4000}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void launch();
            }
          }}
        />
        {!task && (
          <div className="actions templates">
            {prompts.map(([label, t], i) => (
              <button key={label} className="template" onClick={() => insert(t)}>
                <Icon name={["bug", "stack", "decision", "search"][i]} />
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="launchbar">
          {(props.dryRun?.type === "boolean" || props.confirm?.type === "boolean") && (
            <details ref={settings}>
              <summary>Настройки запуска</summary>
              {props.dryRun?.type === "boolean" && (
                <label>
                  <input
                    disabled={busy || unknown}
                    type="checkbox"
                    checked={dry}
                    onChange={(e) => {
                      dryRun(e.target.checked);
                      edit(true);
                    }}
                  />
                  Только оценить маршрут
                </label>
              )}
              {props.confirm?.type === "boolean" && (
                <label>
                  <input
                    disabled={busy || unknown}
                    type="checkbox"
                    checked={confirm}
                    onChange={(e) => {
                      ask(e.target.checked);
                      edit(true);
                    }}
                  />
                  Спросить подтверждение до выполнения
                </label>
              )}
            </details>
          )}
          {unknown ? (
            <p>
              Статус запуска неизвестен.{" "}
              <button className="link" onClick={() => go("/runs")}>
                Проверить запуски
              </button>
            </p>
          ) : (
            <div className="actions">
              <small>{dry ? "Пробный запуск" : confirm ? "С подтверждением" : ""}</small>
              <button className="primary" disabled={!valid} onClick={launch}>
                <Icon name="send" />
                Поставить задачу
              </button>
            </div>
          )}
        </div>
        <InlineError error={error} />
        {!allowed && <small>Нет разрешения на запуск</small>}
        {busy && <PendingReceipt>Отправляем задачу…</PendingReceipt>}
        {run && (
          <button className="link" onClick={() => go("/run/" + pathId(run))}>
            Открыть принятый запуск
          </button>
        )}
      </div>
    </Section>
  );
}

/** @jsxRuntime classic */
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { call, err, go, host, preview, pathId } from "./shared/visibility/bridge";
import { Section } from "./shared/visibility/layout";
import { InlineError, PendingReceipt } from "./shared/visibility/states";
import { entry, type Entry, type Project } from "./host";
const prompts = [
  ["Исправить ошибку", "Разберись, почему …, исправь и проверь результат."],
  ["Спроектировать функцию", "Продумай …, сравни варианты и предложи план."],
  ["Проверить изменения", "Проверь изменения …, найди риски и недостающие тесты."],
  ["Изучить код", "Объясни, как работает …, со ссылками на код."],
];
const fields = [
  ["host", "Хост репозитория"],
  ["path", "Группа / проект"],
  ["local", "Локальный каталог"],
  ["worktrees", "Каталог рабочих копий"],
  ["base", "Базовая ветка"],
] as const;
const blank = { host: "", path: "", local: "", worktrees: "", base: "" };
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
  const [project, set] = useState<Project>(blank),
    [recent, list] = useState<Project[]>([]),
    [task, write] = useState("");
  const [dry, dryRun] = useState(props.dryRun?.default === true),
    [confirm, ask] = useState(props.confirm?.default === true);
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [unknown, lost] = useState(false),
    [run, started] = useState("");
  const [dirty, edit] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null),
    settings = useRef<HTMLDetailsElement>(null),
    lock = useRef(false),
    touched = useRef(false);
  useEffect(() => {
    if (!host) return;
    Promise.all([host.state.get<Project>("selectedProject"), host.state.get<Project[]>("projects")])
      .then(([saved, rows]) => {
        if (!touched.current && saved) set({ ...blank, ...saved });
        list(Array.isArray(rows) ? rows : []);
      })
      .catch((e) => fail(err(e)));
  }, []);
  function update(p: Project) {
    touched.current = true;
    set(p);
    edit(true);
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
  const valid = !!task.trim() && !task.includes("…") && !!installed && allowed && !unknown && !busy;
  async function launch() {
    if (!valid || !installed || lock.current) return;
    const clean = Object.fromEntries(fields.map(([k]) => [k, project[k].trim()])) as Project;
    const { base, worktrees, host: server, path, local } = clean;
    if (
      !server ||
      !path ||
      /[\s/]/.test(server) ||
      /\s/.test(path) ||
      path.startsWith("/") ||
      path.endsWith("/") ||
      !local.startsWith("/") ||
      !worktrees.startsWith("/") ||
      (!base && props.base && !props.base.default)
    ) {
      if (settings.current) settings.current.open = true;
      fail("Укажите проект и абсолютные пути обоих каталогов.");
      return;
    }
    lock.current = true;
    wait(true);
    fail("");
    started("");
    let sent = false;
    try {
      const current = await entry();
      if (current.id !== installed.id || current.version !== installed.version)
        throw Error("Версия изменилась. Обновите страницу перед запуском.");
      const request = task.trim(),
        args: Record<string, unknown> = { request, repo: { host: server, path, local }, worktrees };
      if (
        request.length < (props.request.minLength ?? 1) ||
        request.length > (props.request.maxLength ?? 4000)
      )
        throw Error("Проверьте длину описания задачи.");
      if (props.base && base) args.base = base;
      if (props.dryRun?.type === "boolean") args.dryRun = dry;
      if (props.confirm?.type === "boolean") args.confirm = confirm;
      sent = true;
      const r = await call("workflow.start", {
        id: installed.id,
        version: installed.version,
        directory: local,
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
      if (host)
        await host.state
          .set("selectedProject", clean)
          .catch((e) => fail("Задача запущена. Проект не сохранён. " + err(e)));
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
            {prompts.map(([label, t]) => (
              <button key={label} className="link" onClick={() => insert(t)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <small>
          Проект ·{" "}
          {project.path ? project.host + "/" + project.path + " · " + project.local : "не выбран"}
        </small>
        <details ref={settings}>
          <summary>Настройки запуска</summary>
          {!!recent.length && (
            <div className="actions">
              {recent.map((p) => (
                <button className="link" key={p.local} onClick={() => update(p)}>
                  {p.path} · {p.local}
                </button>
              ))}
            </div>
          )}
          <div className="fields">
            {fields.map(([name, label]) =>
              name === "base" && !props.base ? null : (
                <label key={name}>
                  {label}
                  <input
                    disabled={busy || unknown}
                    value={project[name]}
                    placeholder={name === "base" ? props.base?.default : ""}
                    onChange={(e) => update({ ...project, [name]: e.target.value })}
                  />
                </label>
              ),
            )}
          </div>
          {props.dryRun?.type === "boolean" && (
            <label>
              <input
                disabled={busy}
                type="checkbox"
                checked={dry}
                onChange={(e) => {
                  dryRun(e.target.checked);
                  edit(true);
                }}
              />
              Только определить маршрут
            </label>
          )}
          {props.confirm?.type === "boolean" && (
            <label>
              <input
                disabled={busy}
                type="checkbox"
                checked={confirm}
                onChange={(e) => {
                  ask(e.target.checked);
                  edit(true);
                }}
              />
              Запросить подтверждение до выполнения
            </label>
          )}
        </details>
        <InlineError error={error} />
        {!allowed && <small>Нет разрешения на запуск</small>}
        {busy && <PendingReceipt>Отправляем задачу…</PendingReceipt>}
        {unknown ? (
          <p>
            Статус запуска неизвестен.{" "}
            <button className="link" onClick={() => go("/runs")}>
              Проверить запуски
            </button>
          </p>
        ) : (
          <div className="bar">
            <small>{dry ? "Пробный запуск" : confirm ? "С подтверждением" : ""}</small>
            <button className="primary" disabled={!valid} onClick={launch}>
              Поставить задачу
            </button>
          </div>
        )}
        {run && (
          <button className="link" onClick={() => go("/run/" + pathId(run))}>
            Открыть принятый запуск
          </button>
        )}
      </div>
    </Section>
  );
}

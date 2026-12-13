import { all, call, host, preview, err, type Dict } from "./shared/visibility/bridge";
export type Entry = { id: string; version: string; schema: Dict };
export type Question = { row: Dict; run: string; signature: string };
export const title = (row: Dict) =>
  String(row.name || row.label || row.run).replace(/^\/entry\s*·\s*/, "") || row.run;
export const finished = (row: Dict) =>
  ["finished", "done", "completed", "cancelled", "failed", "stopped", "superseded"].includes(row.state);
const states: Record<string, string> = {
  finished: "Завершено",
  completed: "Завершено",
  done: "Завершено",
  succeeded: "Завершено",
  satisfied: "Завершено",
  passed: "Проверено",
  current: "Сейчас",
  ahead: "Впереди",
  running: "Выполняется",
  queued: "В очереди",
  pending: "В очереди",
  paused: "На паузе",
  waiting: "Ожидает",
  skipped: "Пропущено",
  failed: "Ошибка",
  cancelled: "Остановлено",
  stopped: "Остановлено",
  superseded: "Заменено",
};
export function status(row: Dict, owner = false) {
  if (owner) return "Ждёт вашего решения";
  if (row.about?.startsWith?.("failed:")) return "Ошибка";
  if (row.about === "cancelled") return "Остановлено";
  if (row.about?.startsWith?.("superseded")) return "Заменено";
  return states[row.state || row.status] || "Статус уточняется";
}
async function registry() {
  return (await all("workflow.list", { plugin: "pstack", detail: "full", limit: 100 })).filter(
    (f) => f.builtin?.plugin === "pstack",
  );
}
export async function entry(flows?: Dict[]): Promise<Entry> {
  const items = (flows ?? (await registry())).filter((f) => f.builtin.name === "entry" && !f.broken);
  const f = items[0];
  if (items.length !== 1 || !f.version) throw Error("Не удалось определить установленный оркестратор.");
  const info = await call("workflow.get", { id: f.id });
  const v = info.versions?.find((x: Dict) => x.version === f.version);
  const schema = v?.input,
    p = schema?.properties;
  if (
    !p ||
    v.broken ||
    p.request?.type !== "string" ||
    p.worktrees?.type !== "string" ||
    !["host", "path", "local"].every((k) => p.repo?.properties?.[k]?.type === "string") ||
    schema.required?.some(
      (k: string) => !["request", "repo", "worktrees", "base", "dryRun", "confirm"].includes(k),
    ) ||
    p.repo.required?.some((k: string) => !["host", "path", "local"].includes(k))
  )
    throw Error("Схема запуска изменилась. Проверьте версию pstack.");
  return { id: f.id, version: f.version, schema };
}
export async function inspect(run: string) {
  const view = await call("workflow.inspect", { run, includeResult: true, limit: 100 });
  if (view.run && view.run !== run) throw Error("Изменился адрес запуска");
  await Promise.all(
    ["steps", "sessions", "phases"].map(async (section) => {
      if (view[section + "HasMore"] || view[section + "Total"] > (view[section]?.length || 0))
        view[section] = await all("workflow.inspect", { run, section, limit: 100 }, section);
    }),
  );
  return view;
}
export function matches(q: Dict, run: string, view: Dict) {
  if (q.to?.kind !== "owner" || !q.id) return false;
  const f = q.from;
  if (f?.kind === "run") return f.id === run;
  if (f?.kind === "client" && f.id?.startsWith("run:")) return f.id === "run:" + run;
  return (
    view.status?.requests?.some((r: any) => (r.id ?? r) === q.id) ||
    (f?.kind === "session" && view.sessions?.some((s: Dict) => s.id === f.id || s.ref === f.id))
  );
}
const open = () =>
  all("request.open", { to: { kind: "owner" }, includeInput: true, limit: 100 }, "requests");
async function signature(q: Dict) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([q.id, q.input, q.to, q.from, q.deadline, q.title, q.question]),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}
export async function checkQuestion({ row, run, signature: s }: Question) {
  const [rows, v] = await Promise.all([open(), inspect(run)]);
  const q = rows.find((x) => x.id === row.id);
  if (!q || !matches(q, run, v) || (await signature(q)) !== s)
    throw Error("Вопрос изменился или уже закрыт. Обновите список решений.");
}
async function runRows(ids: Set<string>, page: string, id: string) {
  const byState = async (state: string) => {
    const rows: Dict[] = [];
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await call("workflow.runs", { state, limit: 100, cursor });
      if (!Array.isArray(result.entries)) throw Error("Не удалось прочитать запуски");
      rows.push(...result.entries.filter((r: Dict) => ids.has(r.workflow)));
      if (page === "run" && rows.some((r) => r.run === id)) break;
      if (state === "finished" && ((!page && rows.length >= 5) || page === "decisions")) break;
      cursor = result.nextCursor;
      if (cursor && cursors.has(cursor)) throw Error("Повтор страницы запусков");
      if (cursor) cursors.add(cursor);
    } while (cursor);
    return rows;
  };
  return (await Promise.all(["running", "paused", "finished"].map(byState))).flat();
}
export async function load(page: string, id: string) {
  const flows = await registry();
  const ids = new Set(flows.map((f) => f.id));
  const warnings: string[] = [];
  const viewer = preview ? { owner: true, can: () => true } : await host!.viewer();
  const can = (action: string) => viewer.owner && viewer.can(action);
  const [rows, questions, installed] = await Promise.all([
    runRows(ids, page, id),
    can("request.open")
      ? open().catch((e) => {
          warnings.push(err(e));
          return [];
        })
      : [],
    !page
      ? entry(flows).catch((e) => {
          warnings.push(err(e));
          return undefined;
        })
      : undefined,
  ]);
  const runs = Array.from(
    new Map(rows.filter((r) => ids.has(r.workflow)).map((r) => [r.run, r])).values(),
  ).sort((a, b) => +new Date(b.requestedAt) - +new Date(a.requestedAt));
  const active = runs.filter((r) => !finished(r)),
    recent = runs.filter(finished);
  const decisions: Question[] = [];
  const row = page === "run" ? runs.find((r) => r.run === id) : undefined;
  if (page === "run" && !row) throw Error("Запуск pstack не найден в доступной истории.");
  const view = row ? await inspect(id) : undefined;
  // Run summaries can omit phases. Reuse inspections for owner requests, and
  // otherwise fetch only the five visible active runs, without their results.
  const queue = questions.length
    ? row
      ? [row]
      : active.slice()
    : !page || page === "runs"
      ? active.slice(0, 5).filter((r) => !r.phases?.length)
      : [];
  if (queue.length) {
    const map = new Map<string, Dict>();
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, async () => {
        while (queue.length) {
          const r = queue.shift()!;
          try {
            const detail =
              view ??
              (questions.length
                ? await inspect(r.run)
                : await call<Dict>("workflow.inspect", { run: r.run, section: "phases", limit: 100 }));
            if (detail.run && detail.run !== r.run) throw Error("Изменился адрес запуска");
            if (
              Array.isArray(detail.phases) &&
              detail.phases.length &&
              !detail.phasesHasMore &&
              !(detail.phasesTotal > detail.phases.length)
            ) {
              r.phases = detail.phases;
            }
            map.set(r.run, detail);
          } catch (e) {
            if (questions.length) warnings.push(err(e));
          }
        }
      }),
    );
    for (const q of questions) {
      const hits = Array.from(map).filter(([run, v]) => matches(q, run, v));
      if (hits.length === 1) decisions.push({ row: q, run: hits[0][0], signature: await signature(q) });
    }
  }
  const needs = (r: Dict) => decisions.some((q) => q.run === r.run);
  active.sort((a, b) => Number(needs(b)) - Number(needs(a)));
  return { runs, active, recent, installed, decisions, needs, row, view, warnings, can };
}
export type Data = Awaited<ReturnType<typeof load>>;

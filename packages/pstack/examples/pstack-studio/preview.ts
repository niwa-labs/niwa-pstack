import { fixtures, preview } from "./shared/visibility/bridge";
import {
  sampleWork,
  sampleQuestion,
  sampleTime,
  sampleSession,
  previewSession,
} from "./shared/visibility/fixtures";
function steps(current: number) {
  return ["Подготовка", "Согласование", "Реализация", "Проверка", "Результат"].map((title, i) => ({
    title,
    detail: [
      "Изучены исходные данные и зависимости.",
      "Определить порядок перехода на новую версию.",
      "Внести изменения в модуль.",
      "Проверить совместимость клиентов.",
      "Подготовить отчёт.",
    ][i],
    state: i < current ? "done" : i === current ? "current" : "ahead",
  }));
}
if (preview) {
  const runs =
    preview === "empty"
      ? []
      : sampleWork.map(([name, about], i) => ({
          run: "run" + i,
          name,
          about,
          requestedAt: sampleTime - i * 60000,
          state: "running",
          workflow: "example",
          directory: ["niwa-labs", "Atlas", "niwa-labs", "Relay"][i],
          phases: steps(i === 1 ? 1 : i === 0 ? 2 : 3),
        }));
  let answered = false;
  const roots =
    preview === "empty"
      ? []
      : ["niwa", "plugins", "rin", "pstack"].map((name, i) => ({
          name,
          id: "root-" + String(i + 1).padStart(32, "0"),
          rev: 1,
          source: "config",
          remote: { host: "github.com", path: "niwa-labs/" + name },
          base: "main",
        }));
  fixtures((action, { run, state, id, rev }) => {
    switch (action) {
      case "git.root.list":
        return { items: roots, nextCursor: null };
      case "git.root.resolve": {
        const root = roots.find((r) => r.id === id && r.rev === rev);
        if (!root) throw Error("Нет проекта");
        return { root, local: "/demo/repos/" + root.name, worktreesRoot: "/demo/worktrees" };
      }
      case "workflow.start":
        return { run: "run0" };
      case "workflow.list":
        return {
          items: [{ id: "example", version: "demo", builtin: { plugin: "pstack", name: "entry" } }],
        };
      case "workflow.get":
        return {
          versions: [
            {
              version: "demo",
              input: {
                properties: {
                  request: { type: "string" },
                  repo: {
                    properties: Object.fromEntries(
                      ["host", "path", "local"].map((k) => [k, { type: "string" }]),
                    ),
                  },
                  worktrees: { type: "string" },
                  base: { type: "string", default: "main" },
                  dryRun: { type: "boolean" },
                  confirm: { type: "boolean" },
                },
              },
            },
          ],
        };
      case "workflow.runs":
        return { entries: runs.filter((r) => r.state === state).map(({ phases, ...row }) => row) };
      case "workflow.inspect":
        return {
          run,
          status: {
            state: "running",
            requests: run === "run1" ? ["q"] : [],
            outcome: {
              result: {
                summary: "Проверка зависимостей завершена. План изменений подготовлен.",
                artifacts: ["План обновления", "Список зависимостей"],
              },
            },
          },
          sessions: [
            {
              id: sampleSession,
              harness: "Codex",
              label: "Проверка совместимости",
              startedAt: sampleTime,
              canMessage: true,
            },
            {
              id: "reader",
              harness: "Claude",
              label: "Анализ внешних клиентов",
              end: true,
              startedAt: sampleTime - 1600000,
            },
          ],
          phases: runs.find((r) => r.run === run)?.phases ?? steps(1),
        };
      case "request.open":
        return {
          requests:
            answered || !runs.length
              ? []
              : [
                  {
                    id: "q",
                    to: { kind: "owner" },
                    from: { kind: "run", id: "run1" },
                    input: {
                      kind: "single",
                      title: preview === "dream-review" ? "Согласовать план проверки?" : sampleQuestion,
                      detail:
                        preview === "dream-review"
                          ? "Проверка затронет только тестовую рабочую копию."
                          : sampleWork[1][1],
                      options: [
                        { label: "Разрешить изменение", id: "ok" },
                        { label: "Сохранить прежнее поведение", id: "no" },
                      ],
                    },
                  },
                ],
        };
      case "request.answer":
        answered = true;
        return { accepted: true };
      default:
        return previewSession(action);
    }
  });
}

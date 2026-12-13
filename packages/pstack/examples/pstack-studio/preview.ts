import { fixtures, preview } from "./shared/visibility/bridge";
import {
  sampleWork,
  sampleQuestion,
  sampleTime,
  sampleSession,
  sampleProject,
  previewSession,
} from "./shared/visibility/fixtures";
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
          directory: sampleProject,
        }));
  let answered = false;
  fixtures((action, { run, state }) => {
    switch (action) {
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
        return { entries: runs.filter((r) => r.state === state) };
      case "workflow.inspect":
        return {
          run,
          status: { state: "running", requests: run === "run1" ? ["q"] : [] },
          sessions: [{ id: sampleSession }],
          phases: [{ title: "Проверка", state: "running" }],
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

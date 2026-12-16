import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  STAGES,
  buildEntryPayload,
  formatRunDuration,
  groupPstackPlaybooks,
  normalizeOpenRequests,
  stageOfPlaybook,
  upsertRecentProject,
  type PstackWorkflowItem,
} from "../examples/pstack-app/pstack-meta.ts";
import { buildArgsFromFields, extractSchemaFields, initialFieldDrafts } from "../examples/pstack-app/schema-utils.ts";

const APP_DIR = join(import.meta.dir, "../examples/pstack-app");
const SHARED_EXTERNALS = [
  "react",
  "react-dom",
  "react-dom/client",
  "react/jsx-runtime",
  "react/compiler-runtime",
  "@niwa-labs/niwa/ui-kit",
];

test("pstack-app bundle has valid manifest, HTML shell, styles, and ambient bridge types", () => {
  for (const file of ["app.json", "index.html", "app.tsx", "pstack-meta.ts", "schema-utils.ts", "styles.css", "niwa.d.ts"]) {
    expect(existsSync(join(APP_DIR, file))).toBe(true);
  }
  const manifest = JSON.parse(readFileSync(join(APP_DIR, "app.json"), "utf8")) as Record<string, unknown>;
  expect(manifest).toMatchObject({
    title: "Pstack Workbench",
    entry: "index.html",
    pinned: true,
  });
  const html = readFileSync(join(APP_DIR, "index.html"), "utf8");
  expect(html).toContain('href="/a/_/niwa.css"');
  expect(html).toContain('src="./app.tsx"');
  expect(html).not.toContain("/a/_/niwa.js");
});

test("pstack-app compiles cleanly with Bun.build using Cockpit shared externals", async () => {
  const built = await Bun.build({
    entrypoints: [join(APP_DIR, "app.tsx")],
    format: "esm",
    target: "browser",
    jsx: { runtime: "automatic" },
    external: SHARED_EXTERNALS,
  });
  expect(built.success).toBe(true);
  expect(built.logs.filter((log) => log.level === "error")).toEqual([]);
  expect(built.outputs.length).toBeGreaterThan(0);
  const code = await built.outputs[0]!.text();
  expect(code).toContain("workflow.start");
  expect(code).toContain("pstack.roles");
  expect(code).toContain("workflow.inspect");
});

test("pstack-app contains zero forbidden browser storage, server, or hardcoded localhost patterns", () => {
  const forbidden = [
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bindexedDB\b/,
    /\bBun\.serve\b/,
    /\bcreateServer\b/,
    /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)/,
    /from\s+["'](?:node|bun):/,
  ];
  for (const file of readdirSync(APP_DIR)) {
    if (file === "niwa.d.ts") continue;
    const text = readFileSync(join(APP_DIR, file), "utf8");
    for (const pattern of forbidden) {
      expect({ file, match: pattern.exec(text)?.[0] }).toEqual({ file, match: undefined });
    }
  }
});

test("pstack-meta groups playbooks by stage, builds strict entry payloads, tracks projects, and normalizes requests", () => {
  const workflows: PstackWorkflowItem[] = [
    { id: "wf-entry", description: "Entry", version: "v1", builtin: { plugin: "pstack", name: "entry" } },
    { id: "wf-reframe", description: "Reframe", version: "v1", builtin: { plugin: "pstack", name: "reframe" } },
    { id: "wf-statechart", description: "Statechart", version: "v1", builtin: { plugin: "pstack", name: "statechart" } },
    { id: "wf-feature", description: "Feature", version: "v1", builtin: { plugin: "pstack", name: "feature" } },
    { id: "wf-no-prose", description: "No prose", version: "v1", builtin: { plugin: "pstack", name: "no-prose" } },
    { id: "wf-other", description: "Other", version: "v1", builtin: { plugin: "other", name: "x" } },
  ];

  expect(stageOfPlaybook("reframe")).toBe("discovery");
  expect(stageOfPlaybook("statechart")).toBe("design");
  expect(stageOfPlaybook("no-prose")).toBe("evaluation");
  expect(STAGES.length).toBeGreaterThanOrEqual(5);

  const grouped = groupPstackPlaybooks(workflows, "", "all");
  expect(grouped.flatMap((g) => g.items.map((i) => i.builtin?.name))).toEqual(["reframe", "statechart", "feature", "no-prose"]);
  expect(groupPstackPlaybooks(workflows, "lean", "all")).toEqual([]);
  expect(groupPstackPlaybooks(workflows, "statechart", "design")).toHaveLength(1);

  const project = {
    id: "/work/app",
    label: "app",
    host: "gitlab.example.com",
    path: "acme/app",
    local: "/work/app",
    worktrees: "/var/niwa/worktrees",
    base: "main",
  };
  const recent = upsertRecentProject([project], { ...project, base: "trunk" });
  expect(recent).toHaveLength(1);
  expect(recent[0]?.base).toBe("trunk");

  const payload = buildEntryPayload({
    request: "Clarify checkout flow",
    project,
    flags: { reframe: true, noProse: true, confirm: true, dryRun: false },
    more: { mode: "tla" },
  });
  expect(payload).toEqual({
    ok: true,
    args: {
      request: "Clarify checkout flow",
      repo: { host: "gitlab.example.com", path: "acme/app", local: "/work/app" },
      worktrees: "/var/niwa/worktrees",
      base: "main",
      more: { mode: "tla" },
      reframe: true,
      noProse: true,
      confirm: true,
    },
  });

  const normalized = normalizeOpenRequests({
    requests: [
      { id: "req-1", prompt: "Proceed?", from: { kind: "client", id: "run:run-42" }, options: ["proceed", "cancel"] },
      { id: "req-2", question: "What should change?", from: { kind: "client", id: "run:run-43" } },
    ],
  });
  expect(normalized).toEqual([
    { id: "req-1", prompt: "Proceed?", runId: "run-42", kind: "choice", options: [{ id: "proceed", label: "proceed" }, { id: "cancel", label: "cancel" }] },
    { id: "req-2", prompt: "What should change?", runId: "run-43", kind: "text", options: [] },
  ]);

  expect(formatRunDuration("2026-01-01T00:00:00Z", "2026-01-01T00:02:05Z")).toBe("2m 05s");
});

test("schema-utils extracts playbook-specific fields and builds validated typed arguments", () => {
  const schema = {
    type: "object",
    required: ["task", "repo", "worktrees", "mode"],
    properties: {
      task: { type: "string" },
      repo: { type: "object" },
      worktrees: { type: "string" },
      mode: { type: "string", enum: ["audit", "enforce", "ablate"], default: "audit" },
      tactics: { type: "boolean", default: false },
      trials: { type: "integer", default: 2 },
    },
  };
  const fields = extractSchemaFields(schema, true)!;
  expect(fields.map((f) => f.name)).toEqual(["mode", "tactics", "trials"]);
  const drafts = initialFieldDrafts(fields);
  expect(drafts).toEqual({ mode: "audit", tactics: false, trials: "2" });
  expect(buildArgsFromFields(fields, { mode: "enforce", tactics: true, trials: "3" })).toEqual({
    ok: true,
    value: { mode: "enforce", tactics: true, trials: 3 },
  });
  expect(buildArgsFromFields(fields, { mode: "audit", tactics: false, trials: "2.5" })).toEqual({
    ok: false,
    error: 'Field "trials" must be a valid integer.',
  });
});

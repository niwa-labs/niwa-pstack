import { describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ValidationError } from "@niwa-labs/niwa/core";
import type { Action, ActionContext } from "@niwa-labs/niwa/core";
import { plan } from "@niwa-labs/niwa-plan";
import type { ScriptClient } from "@niwa-labs/niwa/script";
import { createNiwa, plugin, tempDir } from "@niwa-labs/niwa/testing";

import { codeResearch, pstackPlugin } from "../src/index.ts";
import { researchSettings } from "../src/extensions.ts";
import {
  PORT_ACTIONS,
  bennyControlBringUp,
  bennyControlCapabilities,
  bennyControlCleanup,
  bennyControlDrive,
  bennyControlInspect,
  bennyTrackerFind,
} from "../src/ports.ts";
import { registerResearch } from "../src/research-actions.ts";
import { upstreamActions } from "../src/upstream-actions.ts";
import { currentPlan } from "../src/workflows/lib/go.ts";
import { withClient } from "../src/workflows/lib/script.ts";
import { commitFiles, git } from "./mapping-support.ts";
import { ROLES, pstackHost } from "./support.ts";

describe("pstack compact contracts", () => {
  test("plugin declares concise summary", () => {
    const p = pstackPlugin({ roles: ROLES });
    expect(p.summary).toBe("PR bindings, workflow roles, and upstream sync");
  });

  test("disabled benny port stubs are marked internal: true and hidden from default niwa.describe", async () => {
    const made = await pstackHost({ benny: false, withoutPorts: ["tracker", "channel", "control"], onlyBuiltins: ["investigation"] });
    try {
      const publicDesc = await made.asOwner("niwa.describe", { prefix: "benny.", limit: 100 }) as {
        actions: Array<{ name: string; internal?: boolean }>;
      };
      const publicNames = new Set(publicDesc.actions.map((a) => a.name));
      for (const ref of PORT_ACTIONS) {
        expect(publicNames.has(ref.name)).toBe(false);
      }

      const fullDesc = await made.asOwner("niwa.describe", { prefix: "benny.", includeInternal: true, limit: 100 }) as {
        actions: Array<{ name: string; internal?: boolean }>;
      };
      const byName = new Map(fullDesc.actions.map((a) => [a.name, a]));
      for (const ref of PORT_ACTIONS) {
        expect(byName.get(ref.name)?.internal).toBe(true);
      }
    } finally {
      await made.close();
    }
  }, 60_000);

  test("pstack.feature.research.settings paginates at default 10 and report omits markdown by default", async () => {
    const home = await tempDir("pstack-research-compact");
    const host = createNiwa({ home });
    const actions = new Map<string, Action<unknown, unknown>>();
    const extensions = Array.from({ length: 13 }, (_, idx) =>
      codeResearch({ name: `seat-${String(idx + 1).padStart(2, "0")}`, harness: "lead" }),
    );
    host.use(plugin("test-research", (api) => {
      registerResearch({
        artifacts: api.artifacts,
        action: (a) => actions.set(a.name, a),
      }, researchSettings(extensions));
    }));
    try {
      const settingsAction = actions.get("pstack.feature.research.settings")!;
      const p1 = settingsAction.output.parse(
        await settingsAction.run(settingsAction.input.parse({}), {} as ActionContext),
      ) as { items: Array<{ name: string }>; nextCursor?: string; hasMore?: true };
      expect(p1.items).toHaveLength(10);
      expect(p1.hasMore).toBe(true);
      expect(p1.nextCursor).toBeDefined();

      const p2 = settingsAction.output.parse(
        await settingsAction.run(settingsAction.input.parse({ cursor: p1.nextCursor }), {} as ActionContext),
      ) as { items: Array<{ name: string }>; nextCursor?: string; hasMore?: true };
      expect(p2.items).toHaveLength(3);
      expect(p2.hasMore).toBeUndefined();
      expect(p2.nextCursor).toBeUndefined();
      expect([...p1.items, ...p2.items].map((s) => s.name)).toEqual(extensions.map((e) => e.name));

      await expect(
        settingsAction.run(settingsAction.input.parse({ cursor: "invalid-cursor" }), {} as ActionContext),
      ).rejects.toBeInstanceOf(ValidationError);

      const reportAction = actions.get("pstack.feature.research.report")!;
      const defaultOut = reportAction.output.parse(
        await reportAction.run(reportAction.input.parse({ repo: "/work/repo", markdown: "# Findings\nDetails." }), {} as ActionContext),
      ) as { artifact: { digest: string; size: number; type: string }; markdown?: string };
      expect(defaultOut.artifact.type).toBe("text/markdown");
      expect(defaultOut.markdown).toBeUndefined();

      const echoedOut = reportAction.output.parse(
        await reportAction.run(
          reportAction.input.parse({ repo: "/work/repo", markdown: "# Findings\nDetails.", includeMarkdown: true }),
          {} as ActionContext,
        ),
      ) as { artifact: { digest: string }; markdown?: string };
      expect(echoedOut.artifact.digest).toBe(defaultOut.artifact.digest);
      expect(echoedOut.markdown).toBe("# Findings\nDetails.");
    } finally {
      await host.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("pstack.upstream.state returns sorted paginated changed paths and rejects stale cursors", async () => {
    const home = realpathSync(await tempDir("pstack-upstream-state"));
    const wt = join(home, "worktrees", "wt-test");
    mkdirSync(wt, { recursive: true });
    try {
      git(wt, "init", "-q", "-b", "main");
      const base = commitFiles(wt, { "README.md": "seed\n" }, "base");
      const changes: Record<string, string> = {};
      for (let i = 1; i <= 25; i += 1) {
        const dir = i <= 15 ? "src" : "docs";
        changes[`${dir}/file-${String(i).padStart(2, "0")}.ts`] = `export const n = ${String(i)};\n`;
      }
      const head = commitFiles(wt, changes, "many files");

      const stateAction = upstreamActions(() => home).find((a) => a.name === "pstack.upstream.state")!;
      const page1 = stateAction.output.parse(
        await stateAction.run(stateAction.input.parse({ place: wt, base }), {} as ActionContext),
      ) as { head: string; changed: string[]; totalChanged: number; nextCursor?: string; hasMore?: true };
      expect(page1.head).toBe(head);
      expect(page1.totalChanged).toBe(25);
      expect(page1.changed).toHaveLength(20);
      expect(page1.hasMore).toBe(true);
      expect(page1.nextCursor).toBeDefined();

      const page2 = stateAction.output.parse(
        await stateAction.run(stateAction.input.parse({ place: wt, base, cursor: page1.nextCursor }), {} as ActionContext),
      ) as { head: string; changed: string[]; totalChanged: number; nextCursor?: string; hasMore?: true };
      expect(page2.head).toBe(head);
      expect(page2.changed).toHaveLength(5);
      expect(page2.hasMore).toBeUndefined();
      expect(page2.nextCursor).toBeUndefined();
      expect([...page1.changed, ...page2.changed]).toEqual(Object.keys(changes).sort());

      // Prefix filter
      const filtered = stateAction.output.parse(
        await stateAction.run(stateAction.input.parse({ place: wt, base, prefix: "docs/" }), {} as ActionContext),
      ) as { changed: string[]; totalChanged: number };
      expect(filtered.totalChanged).toBe(10);
      expect(filtered.changed.every((p) => p.startsWith("docs/"))).toBe(true);

      // Moving HEAD invalidates the prior cursor
      writeFileSync(join(wt, "extra.txt"), "moved\n");
      git(wt, "add", ".");
      git(wt, "commit", "-q", "-m", "move head");
      await expect(
        stateAction.run(stateAction.input.parse({ place: wt, base, cursor: page1.nextCursor }), {} as ActionContext),
      ).rejects.toBeInstanceOf(ValidationError);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("benny port schemas enforce pagination and byte-chunking bounds", () => {
    expect(bennyTrackerFind.input.safeParse({ text: "err", limit: 10, cursor: "abc" }).success).toBe(true);
    expect(bennyTrackerFind.input.safeParse({ text: "err", limit: 0 }).success).toBe(false);
    expect(bennyTrackerFind.input.safeParse({ text: "err", limit: 101 }).success).toBe(false);

    expect(bennyControlCapabilities.input.safeParse({ section: "features", limit: 20, cursor: "c" }).success).toBe(true);
    expect(bennyControlBringUp.input.safeParse({ revision: "abc", worktree: "/w", artifacts: "/a", section: "markers", limit: 20 }).success).toBe(true);
    expect(bennyControlCleanup.input.safeParse({ session: "s", section: "stopped", limit: 20 }).success).toBe(true);

    expect(bennyControlDrive.input.safeParse({ session: "s", step: "click", receipt: "rcpt-1", offsetBytes: 0, maxBytes: 4096 }).success).toBe(true);
    expect(bennyControlDrive.input.safeParse({ session: "s", step: "click", maxBytes: 32_769 }).success).toBe(false);
    expect(bennyControlDrive.output.safeParse({ observed: "ok", receipt: "rcpt-1", offsetBytes: 0, totalBytes: 2 }).success).toBe(true);
    expect(bennyControlInspect.input.safeParse({ session: "s", query: "tree", receipt: "rcpt-2", offsetBytes: 100, maxBytes: 32_768 }).success).toBe(true);
    expect(bennyControlInspect.input.safeParse({ session: "s", query: "tree", maxBytes: 0 }).success).toBe(false);
    expect(bennyControlInspect.output.safeParse({ state: "tree", receipt: "rcpt-2", offsetBytes: 0, totalBytes: 4 }).success).toBe(true);
  });

  test("currentPlan requests detail: full on every page so long item text (INTERACTION_REVIEW) and notes are never truncated", async () => {
    const home = await tempDir("pstack-current-plan-full");
    const host = createNiwa({ home });
    host.use(plan());
    await host.serve();
    try {
      const longText1 = `${"Implement auth migration step with full backwards compatibility checks. ".repeat(5)}INTERACTION_REVIEW`;
      const longNote1 = `${"Requires careful staging verification across tenants before promotion. ".repeat(5)}after item-001`;
      const longText2 = `${"Finalize second-page rollout verification and smoke suite execution. ".repeat(5)}INTERACTION_REVIEW`;
      const longNote2 = `${"Wait for first wave metrics and canary approval before enabling. ".repeat(5)}after item-099`;
      expect(longText1.length).toBeGreaterThan(300);
      expect(longNote1.length).toBeGreaterThan(300);
      expect(longText2.length).toBeGreaterThan(300);
      expect(longNote2.length).toBeGreaterThan(300);

      const items = Array.from({ length: 105 }, (_, idx) => {
        const id = `item-${String(idx + 1).padStart(3, "0")}`;
        if (idx === 1) return { id, text: longText1, state: "planned" as const, note: longNote1 };
        if (idx === 102) return { id, text: longText2, state: "planned" as const, note: longNote2 };
        return { id, text: `Step ${String(idx + 1)}`, state: "planned" as const };
      });
      await host.call("plan.set" as never, { of: "epic-long", goal: "Ship safely", items } as never);

      // Without detail: "full", plan.get truncates long text/note at 240 chars.
      const summaryPage = (await host.call("plan.get" as never, { of: "epic-long", limit: 10 } as never)) as {
        items: Array<{ id: string; text: string; note?: string; textTruncated?: true; noteTruncated?: true }>;
      };
      const summaryItem = summaryPage.items.find((i) => i.id === "item-002")!;
      expect(summaryItem.textTruncated).toBe(true);
      expect(summaryItem.text).not.toContain("INTERACTION_REVIEW");
      expect(summaryItem.noteTruncated).toBe(true);
      expect(summaryItem.note).not.toContain("after item-001");

      // currentPlan() passes detail: "full" on both page 1 and page 2 and preserves full text & note.
      const seenCalls: Array<{ name: string; input: unknown }> = [];
      const fakeClient = {
        call: async (name: string, input: unknown) => {
          seenCalls.push({ name, input });
          return await host.call(name as never, input as never);
        },
      } as unknown as ScriptClient;

      const loaded = await withClient(fakeClient, () => currentPlan("test-plan", "epic-long"));
      expect(loaded.items).toHaveLength(105);
      expect(seenCalls).toHaveLength(2);
      expect(seenCalls.every((c) => c.name === "plan.get" && (c.input as { detail?: string }).detail === "full")).toBe(true);

      const page1Item = loaded.items.find((i) => i.id === "item-002")!;
      expect(page1Item.text).toBe(longText1);
      expect(page1Item.note).toBe(longNote1);

      const page2Item = loaded.items.find((i) => i.id === "item-103")!;
      expect(page2Item.text).toBe(longText2);
      expect(page2Item.note).toBe(longNote2);
    } finally {
      await host.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});

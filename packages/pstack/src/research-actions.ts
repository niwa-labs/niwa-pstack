import { action, actionRef, ArtifactRefSchema, decodeCursor, encodeCursor, ValidationError } from "@niwa-labs/niwa/core";
import { withBlocks } from "@niwa-labs/niwa/harness/options";
import type { PluginApi } from "@niwa-labs/niwa/plugin";
import { z } from "zod";

import type { researchSettings } from "./extensions.ts";

const DEFAULT_SETTINGS_LIMIT = 10;
const SettingsCursorKey = z.strictObject({ index: z.number().int().nonnegative() });

// The report lives in Niwa's artifact store. The researcher returns the Markdown through its
// structured answer, so its sandbox needs no write access to the repo or to the artifact store.
const report = actionRef("pstack.feature.research.report", {
  description: "Persist feature research Markdown as a verified host artifact. Returns artifact ref; pass includeMarkdown to echo text.",
  input: z.strictObject({
    repo: z.string().min(1).describe("Target repository identifier"),
    markdown: z.string().trim().min(1).max(12000).describe("Research report Markdown (1-12000 chars)"),
    includeMarkdown: z.boolean().optional().describe("Echo stored Markdown string alongside artifact ref"),
  }),
  output: z.strictObject({
    artifact: ArtifactRefSchema,
    markdown: z.string().optional(),
  }),
  target: ({ repo }) => repo,
});

export function registerResearch(api: Pick<PluginApi, "action" | "artifacts">, settings: ReturnType<typeof researchSettings>): void {
  api.action(action("pstack.feature.research.settings", {
    description: "List ordered code-research harness seats configured for pstack feature research (default limit 10).",
    input: z.strictObject({
      limit: z.number().int().min(1).max(100).optional().describe("Max research seats per page (default 10, max 100)"),
      cursor: z.string().min(1).max(2048).optional().describe("Pagination cursor from previous nextCursor"),
    }),
    output: z.strictObject({
      items: z.array(withBlocks(z.object({
        name: z.string(),
        kind: z.literal("codeResearch"),
        harness: z.string(),
        model: z.string().optional(),
        effort: z.string().optional(),
      }))),
      nextCursor: z.string().min(1).optional(),
      hasMore: z.literal(true).optional(),
    }),
    recovery: "repeat",
    effect: "read",
    world: "niwa",
    run: (input) => {
      const limit = input.limit ?? DEFAULT_SETTINGS_LIMIT;
      let startIndex = 0;
      if (input.cursor !== undefined) {
        const decoded = decodeCursor(input.cursor, {
          action: "pstack.feature.research.settings",
          keySchema: SettingsCursorKey,
        });
        if (decoded.key.index > settings.length) {
          throw new ValidationError(
            'the cursor is not valid for "pstack.feature.research.settings": pass nextCursor from the previous page with the same filters',
          );
        }
        startIndex = decoded.key.index;
      }
      const slice = settings.slice(startIndex, startIndex + limit + 1);
      const hasMore = slice.length > limit;
      const items = hasMore ? slice.slice(0, limit) : slice;
      const nextCursor = hasMore
        ? encodeCursor({ a: "pstack.feature.research.settings", k: { index: startIndex + items.length } })
        : undefined;
      return {
        items,
        ...(nextCursor === undefined ? {} : { nextCursor, hasMore: true as const }),
      };
    },
  }));
  api.action(action(report, {
    recovery: "repeat",
    idempotent: true,
    effect: "write",
    world: "local",
    run({ markdown, includeMarkdown }) {
      const artifact = api.artifacts.put(markdown, "text/markdown");
      const stored = new TextDecoder("utf-8", { fatal: true }).decode(api.artifacts.read(artifact));
      if (stored !== markdown) throw new Error(`Feature research artifact ${artifact.digest} did not match the report`);
      return { artifact, ...(includeMarkdown === true ? { markdown: stored } : {}) };
    },
  }));
}

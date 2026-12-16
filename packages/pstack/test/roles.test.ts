// The roles: the author writes only in a box, a verdict counts only from a seat that did not write the code,
// and every seat carries optional harness-kind option blocks through roles and seatOptions.

import { expect, test } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

import { createNiwa, plugin, tempHome } from "@niwa-labs/niwa/testing";

import { pstackPlugin } from "../src/plugin.ts";
import { pstackSeat } from "../src/routing.ts";
import { pstackAuthorOptions, pstackRoles } from "../src/records.ts";
import { Roles } from "../src/roles.ts";
import type { RolesInput } from "../src/roles.ts";
import { seatOptions } from "../src/workflows/lib/script.ts";
import { ROLES } from "./support.ts";

test("an author without a box is refused", () => {
  const parsed = Roles.safeParse({ ...ROLES, author: { harness: "author" } });
  expect(parsed.success).toBe(false);
  expect(Roles.safeParse({ ...ROLES, author: { harness: "author", box: false } }).error?.issues[0]?.message).toContain("box: true");
});

test("a verifier on the author's harness is refused", () => {
  const parsed = Roles.safeParse({ ...ROLES, verifier: { harness: "author" } });
  expect(parsed.error?.issues[0]?.message).toContain("did not write the code");
});

test("the roles of the tests are a definition", () => {
  expect(Roles.parse(ROLES).author.box).toBe(true);
});

test("seats accept typed harness option blocks and reject non-object extra keys", () => {
  const configured: RolesInput = {
    lead: { harness: "lead", claude: { advisor: false } },
    author: { harness: "author", box: true, model: "m-author", effort: "high", ncode: { preset: "coder", ptc: false } },
    reviewer: { harness: "reviewer", pi: { codemode: true } },
    verifier: { harness: "verifier", vendor: "other", ncode: { preset: "explore", structuralGuards: true } },
    judge: { harness: "judge", vendor: "third", agy: { agent: "review" } },
  };
  const parsed = Roles.parse(configured);
  expect(parsed.lead).toEqual({ harness: "lead", claude: { advisor: false } });
  expect(parsed.author).toEqual({
    harness: "author",
    box: true,
    model: "m-author",
    effort: "high",
    ncode: { preset: "coder", ptc: false },
  });
  expect(parsed.reviewer).toEqual({ harness: "reviewer", pi: { codemode: true } });
  expect(parsed.verifier).toEqual({
    harness: "verifier",
    vendor: "other",
    ncode: { preset: "explore", structuralGuards: true },
  });
  expect(parsed.judge).toEqual({ harness: "judge", vendor: "third", agy: { agent: "review" } });

  // Custom third-party object blocks are allowed; non-object unknown keys are strictly rejected.
  expect(Roles.safeParse({ ...ROLES, lead: { harness: "lead", acme: { speed: "fast" } } }).success).toBe(true);
  for (const bad of [{ modle: "x" }, { ptc: false }, { count: 1 }, { list: ["a"] }, { empty: null }]) {
    expect(Roles.safeParse({ ...ROLES, lead: { harness: "lead", ...bad } }).success, JSON.stringify(bad)).toBe(false);
    expect(Roles.safeParse({ ...ROLES, author: { harness: "author", box: true, ...bad } }).success, JSON.stringify(bad)).toBe(false);
  }
});

test("seatOptions forwards harness option blocks while stripping role-only fields", () => {
  expect(
    seatOptions({
      harness: "ncode",
      vendor: "minimax",
      model: "m-1",
      effort: "high",
      ncode: { preset: "coder", ptc: false },
    }),
  ).toEqual({
    harness: "ncode",
    model: "m-1",
    effort: "high",
    ncode: { preset: "coder", ptc: false },
  });

  expect(
    seatOptions({
      harness: "pi",
      pi: { codemode: true },
    }),
  ).toEqual({
    harness: "pi",
    pi: { codemode: true },
  });
});

test("the assignment keeps harness blocks separate from sandbox preparation", async () => {
  const home = await tempHome();
  const niwa = createNiwa({ home: home.path });
  const roles: RolesInput = {
    lead: { harness: "lead", pi: { codemode: true } },
    author: { harness: "author", box: true, model: "m-author", effort: "medium", ncode: { preset: "coder", ptc: false } },
    reviewer: { harness: "reviewer", claude: { advisor: false } },
    verifier: { harness: "verifier", vendor: "other" },
  };
  niwa.use(pstackPlugin({ roles, forges: ["gitlab.example.com"] }), plugin("workflow", () => {}));
  await niwa.serve();
  try {
    const wt = join(realpathSync(home.path), "worktrees", "wt-1");
    mkdirSync(wt, { recursive: true });

    const servedRoles = await niwa.call(pstackRoles, {});
    expect(servedRoles.lead).toEqual({ harness: "lead", pi: { codemode: true } });
    expect(servedRoles.author).toEqual({
      harness: "author",
      box: true,
      model: "m-author",
      effort: "medium",
      ncode: { preset: "coder", ptc: false },
    });

    const pinned = await niwa.call(pstackSeat, { playbook: "feature", attempt: 1 });
    expect(pinned.author).toEqual(servedRoles.author);
    const authorOpts = await niwa.call(pstackAuthorOptions, { seatId: pinned.seatId, place: wt });
    expect(authorOpts).toEqual({
      cwd: wt,
      box: { allow: ["project", { net: "gitlab.example.com" }] },
    });
  } finally {
    await niwa.close();
    await home.cleanup();
  }
});

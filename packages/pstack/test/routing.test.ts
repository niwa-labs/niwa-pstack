import { expect, test } from "bun:test";
import { createNiwa, plugin, tempHome } from "@niwa-labs/niwa/testing";
import type { ScriptClient } from "@niwa-labs/niwa/script";

import { pstack } from "../src/composition.ts";
import type { PstackCompositionOptions } from "../src/composition.ts";
import { pstackPlugin } from "../src/plugin.ts";
import { pstackSeat, pstackPreflight, resolveSeats } from "../src/routing.ts";
import type { PstackRouteContext } from "../src/routing.ts";
import { Roles } from "../src/roles.ts";
import { authorOptions, seatOptions, withTask } from "../src/workflows/lib/script.ts";
import { ROLES, pstackHost, FORGE_HOST } from "./support.ts";

const profiles = {
  quick: { harness: "ncode", vendor: "a", description: "Small tasks", model: "quick", options: { ncode: { preset: "fast" } } },
  deep: { harness: "ncode", vendor: "b", description: "Difficult tasks", model: "deep", effort: "high" },
};

function checkNames(base: PstackCompositionOptions) {
  pstack({ ...base, profiles, route: ctx => ctx.role === "author" ? "quick" : "deep" });
  // @ts-expect-error a route cannot invent a profile name
  pstack({ ...base, profiles, route: () => "typo" });
  // @ts-expect-error invalid budget
  pstack({ ...base, profiles, route: ctx => ctx.budget === "unlimited" ? "deep" : "quick" });
}
void checkNames;

const attempt = { playbook: "feature", attempt: 1 };
const defaults = pstackSeat.input.parse(attempt);

test("owner fields select the first lead and all panel roles without an estimate", () => {
  const calls: PstackRouteContext[] = [];
  const route = (ctx: PstackRouteContext) => {
    calls.push(ctx);
    if (ctx.role === "author") return "quick";
    if (ctx.role === "lead" && ctx.budget === "small") return "quick";
    return ctx.complexity === "hard" || ctx.authorVendor === "a" ? "deep" : "quick";
  };
  expect(defaults).toEqual({ ...attempt, complexity: "standard", budget: "medium", risk: "medium" });
  for (const key of ["complexity", "risk", "budget"]) expect(pstackSeat.input.safeParse({ ...attempt, [key]: "other" }).success).toBe(false);
  const context = { ...attempt, complexity: "hard", budget: "small", risk: "high" } as const;
  const seats = resolveSeats(Roles.parse(ROLES), { profiles, route }, context);
  expect(calls.map(c => c.role).sort()).toEqual(["author", "judge", "lead", "reviewer", "verifier"]);
  for (const call of calls) expect(call).toMatchObject({ ...context, authorVendor: call.role === "author" ? undefined : "a" });
  expect(seatOptions(seats.lead)).toEqual({ harness: "ncode", profile: "quick" });
  expect(seatOptions(seats.verifier)).toEqual({ harness: "ncode", profile: "deep" });
  expect(seats.author.box).toBe(true);
});

test("replay reads the journal after route changes, a new attempt resolves again", async () => {
  const home = await tempHome();
  const host = createNiwa({ home: home.path });
  let version = "first";
  let calls = 0;
  host.use(pstackPlugin({ roles: ROLES, route: ctx => {
    calls++;
    return { harness: ctx.role, model: version + ctx.attempt };
  } }), plugin("workflow", () => {}));
  await host.serve();
  try {
    const [first, duplicate] = await Promise.all([host.call(pstackSeat, attempt), host.call(pstackSeat, attempt)]);
    expect(duplicate).toEqual(first);
    version = "changed";
    expect(await host.call(pstackSeat, attempt)).toEqual(first);
    expect(calls).toBe(5);
    await expect(host.call(pstackSeat, { ...attempt, budget: "large" })).rejects.toThrow("profile changed");
    const next = await host.call(pstackSeat, { ...attempt, attempt: 2 });
    expect(next.seatId).not.toBe(first.seatId);
    expect(next.lead.model).toBe("changed2");
  } finally {
    await host.close();
    await home.cleanup();
  }
});

test("explicit vendors decide independence across installations and high risk requires evidence of provenance", () => {
  const roles = Roles.parse(ROLES);
  expect(resolveSeats(roles, {}, defaults)).toEqual(roles);
  expect(() => resolveSeats(roles, {}, { ...defaults, risk: "high" })).toThrow("explicit");
  for (const role of ["reviewer", "verifier"] as const) {
    expect(() => resolveSeats(roles, {
      route: ctx => ({ harness: ctx.role, vendor: ctx.role === role ? "author" : ctx.role }),
    }, defaults)).toThrow(role);
  }
  expect(() => resolveSeats(roles, { profiles, route: () => "absent" }, defaults)).toThrow("Unknown");
  expect(() => resolveSeats(roles, {
    profiles: { unsafe: { ...profiles.quick, box: false } }, route: () => "unsafe",
  }, defaults)).toThrow("box");
});

test("scratch panels never inherit the author's model, effort or harness blocks", async () => {
  const client = {
    call: async (name: string, input: unknown) => {
      if (name === "pstack.seat") return { ...ROLES, seatId: "pinned", author: { ...ROLES.author, ncode: { ptc: true }, model: "m", effort: "high" } };
      expect(name).toBe("pstack.author.options");
      expect(input).toEqual({ seatId: "pinned", place: "/tree" });
      return { cwd: "/real", box: { allow: ["project"] }, ncode: { ptc: true } };
    },
  } as unknown as ScriptClient;
  const settings = await withTask(client, "feature", {}, () => authorOptions("panel", "/tree", { selected: {
    harness: "claude", claude: { advisor: false },
  } }));
  expect(settings).toEqual({ harness: "claude", claude: { advisor: false }, cwd: "/real", box: { allow: ["project"] } });
});

test("preflight checks actual installations, approved forge and independent reviewers without taking a seat", async () => {
  const made = await pstackHost({ installed:["lead","author","reviewer","verifier"], onlyBuiltins:[], benny:false });
  try {
    expect(await made.host.call(pstackPreflight,{ playbook:"feature", independent:true, forge:FORGE_HOST })).toEqual({available:true});
    expect(await made.host.call(pstackPreflight,{ playbook:"feature", forge:"other.invalid" })).toEqual({
      available: false, reason: expect.stringMatching(/authorized forge/),
    });
    expect(await made.host.call(pstackPreflight,{ playbook:"feature" })).toEqual({
      available: false, reason: expect.stringMatching(/authorized forge/),
    });
    expect(await made.host.call(pstackPreflight,{ playbook:"investigation", independent:true })).toEqual({
      available: false, reason: expect.stringMatching(/Independent review/),
    });
    expect(await made.host.call(pstackPreflight,{ playbook:"feature", risk:"high", forge:FORGE_HOST })).toEqual({
      available: false, reason: expect.stringMatching(/explicit/),
    });
    await expect(made.host.call(pstackPreflight,{ playbook:"unknown" as "feature" })).rejects.toThrow();
    await expect(made.host.call(pstackPreflight,{ playbook:"feature", forge:"" })).rejects.toThrow();
    expect((await made.host.records.read()).filter(row=>row.type==="pstack.seat")).toHaveLength(0);
    expect(made.harnesses.calls).toHaveLength(0);
  } finally { await made.close(); }
  const short = await pstackHost({installed:["lead"],onlyBuiltins:[],benny:false});
  try {
    expect(await short.host.call(pstackPreflight,{playbook:"investigation"})).toEqual({available:true});
    expect(await short.host.call(pstackPreflight,{playbook:"bug-fix", forge:FORGE_HOST})).toEqual({
      available: false, reason: expect.stringMatching(/harness unavailable/),
    });
  } finally { await short.close(); }
},30_000);

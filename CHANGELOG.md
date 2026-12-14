# Changelog

## Unreleased

- Sync `@niwa-labs/pstack` to upstream `cursor/plugins` commit `c6a1d764`,
  growing the built-in catalog from 22 to 25 playbooks by adding `reframe`,
  `no-prose` (including a `no-prose` PR binding lane), and `statechart`
  (TLA+ and Lean 4 soundness-checked diagramming) with matching suite
  scenarios and 716 upstream provenance mappings, and upgrade `eval` with
  preregistered deterministic checks, multi-trial `pass^k`/spread noise
  detection, negative controls, counterbalanced A/B `pairwiseSwap` judging,
  transcript adherence and contamination auditing, and promote/trim/reject
  recommendations.
- Extend the `entry` and `entry-with-research` orchestrators to four phases
  (`Reframe`, `Route`, `Confirm`, `Run`) with direct `playbook`/`more`
  selection, optional pre-routing `reframe`, `noProse` guidance, interactive
  `confirm`, and `dryRun` planning returning
  `ran | planned | cancelled | finished`.
- Export `@niwa-labs/pstack/surface` and `@niwa-labs/pstack/ui`, offering
  `pstack.runs` (with homogeneous-unit critical-path progress across
  `rounds`, `turns`, `steps`, or `lower-bound`, run- and phase-level
  historical medians computed from other completed runs, and audience
  redaction) and `pstack.benny` `SURFACE_SOURCE` / `GLANCE_SLICE` slices.
- Add trusted `@niwa-labs/ui` screens (`pstack.studio` with Overview, Runs,
  Decisions, Benny, and Roles tabs, run detail view, one-click `git.root`
  selection, remote-less local repository support, and `dryRun`/`confirm`
  launch controls, plus `pstack.pr` for PR binding verification), alongside
  standalone reference Niwa Apps under `packages/pstack/examples/pstack-app/`
  and `packages/pstack/examples/pstack-studio/` (which suppresses false
  stale banners via response fingerprinting).
- Sync `scripts/check-boundaries.ts` and workspace overrides with
  `@niwa-labs/cass`, `@niwa-labs/continuity`, `@niwa-labs/swarm`,
  `@niwa-labs/client/lite`, `@niwa-labs/surface`, `@niwa-labs/ui`,
  `@niwa-labs/adapters`, and `@niwa-labs/tui`, replacing
  `@niwa-labs/cockpit-sdk`.

## 0.4.0 — 2026-12-12

- Sync the shared import-boundary graph with `@niwa-labs/apps` and align
  `@niwa-labs/pstack` on version `0.4.0` alongside Niwa `0.7.0` and
  Niwa Plugins `0.4.0`.

## 0.3.0 — 2026-12-10

- Compact pstack actions, Benny port contracts, and workflow callers; request
  full plan detail in `currentPlan` and include receipt data in Benny port
  responses.
- Sync the shared import-boundary graph with `@niwa-labs/harness-agy`.

## 0.2.0 — 2026-12-09

- Offer built-in playbooks ready to run by default while preserving opt-in
  `gated: true` candidate promotion through the pstack suite.
- Add optional pre-planning code research (`codeResearch`) before feature
  planning and restore upstream decisions and evidence in delivery scenarios.
- Migrate pstack workflows and tests to explicit Niwa step keys, update pull
  request binding provenance for native workflow runs, drop dead worktree
  session checks from `worktree-cleanup`, and sync workspace overrides and
  import boundaries with `@niwa-labs/kv` and updated harness packages.

## 0.1.0 — 2026-11-22

- Initial release of `@niwa-labs/pstack`: 22 built-in delivery playbooks
  adapted from `cursor/plugins` with upstream snapshot mapping
  (`@niwa-labs/upstream-map`), boxed authoring lanes and independent verifier
  attestations, plan-revision merge policy, the `suite` verification
  workflow, and the optional Benny agent with custom tracker, channel, and
  product-control ports.

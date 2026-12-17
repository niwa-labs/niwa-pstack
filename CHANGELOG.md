# Changelog

## 0.7.0 — 2026-12-17

- Add read-only `pstack.preflight` to verify role harnesses, independent
  review separation, and forge access before starting a run, returning
  structured `{ available: false, reason }` responses on unavailability.
- Update dependencies to `@niwa-labs/niwa` `^0.10.6` and `@niwa-labs/niwa-*`
  `^0.7.0`.

## 0.6.1 — 2026-12-16

- Update workspace lockfile to `@niwa-labs/niwa` `0.10.2`.
- Stabilize macOS CI release builds by ensuring ImageMagick (`magick`) is
  available for visual parity tests and raising tight lane test timeouts.

## 0.6.0 — 2026-12-16

- Rename the package to `@niwa-labs/niwa-pstack`, migrate all imports and
  built-in playbooks to `@niwa-labs/niwa/*` and `@niwa-labs/niwa-*` plugins
  with peer dependencies on `@niwa-labs/niwa`, and add GitHub Actions OIDC
  release verification and publishing.
- Wire shared worktree cleanup policies into P-Stack playbooks, pin routed role
  seats per attempt with isolated author sandbox settings, and support harness
  option blocks on role seats.

## 0.5.0 — 2026-12-14

- Sync `@niwa-labs/pstack` to upstream `cursor/plugins` `c6a1d764`, adding
  `reframe`, `no-prose`, and `statechart` playbooks (25 total) and expanded
  `eval` controls.
- Extend `entry` and `entry-with-research` orchestrators with direct playbook
  selection, pre-routing reframe, `noProse`, `confirm`, and `dryRun`.
- Add `pstack.runs` (with critical-path progress and historical medians) and
  `pstack.benny` surface slices plus trusted `pstack.studio` (one-click
  `git.root` selection, including remote-less repos) and `pstack.pr` screens.
- Sync workspace boundary checks and overrides with recent Niwa and plugin
  packages.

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

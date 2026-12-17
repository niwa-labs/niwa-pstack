# pstack

`@niwa-labs/niwa-pstack` brings the pstack delivery playbooks and companion skills from
[cursor/plugins](https://github.com/cursor/plugins/tree/c6a1d764ee9eb0308ee099e17c04e566c76128b9/pstack)
to [Niwa](https://github.com/niwa-labs/niwa) as 25 built-in workflows.
An entry workflow routes requests to the appropriate playbook, from vocabulary
reframing, formal statecharts and Lean 4 proof checks, and prose audits to bug
fixes, pull request review, blinded evaluations, and shipping, with optional
pre-routing reframing, no-prose discipline, owner confirmation, dry runs, and
pre-planning code research extensions. Workflows can wait for a
decision or a forge result and resume through Niwa's journal. In delivery lanes
a boxed author works in a Git worktree. A separate verifier records gate and
live verdicts, and the forge reports the pipeline and the commit pair
considered for merging.

Niwa provides sessions, worktrees, workflow execution and operator surfaces.
[Niwa Plugins](https://github.com/niwa-labs/niwa-plugins) supplies forge for
merge requests and pipelines, evidence for attestations, watch for stalled
sessions and runs, and plan for revisions. The pstack composition installs
these four packages and its workflows tie the owner's approval to the
specific plan revision being delivered.

Benny is an optional agent that triages incoming reports, reproduces
confirmed bugs and can open a draft pull request. Enable him with plugins
that implement your issue tracker, report channel and product-control ports.

Version 0.7.0 is the current release. The [changelog](CHANGELOG.md) lists every
version from the first.

## Add pstack to a source host

Use the [Niwa source setup](https://github.com/niwa-labs/niwa#run-it-from-source)
and the sibling checkouts below. The [package guide](packages/pstack/README.md)
shows the TypeScript composition, optional extensions and each playbook. In the
workspace's `host.ts`, import `addressingOf` and `pstack` from
`./pstack/packages/pstack/src/index.ts` for that example. Give the composition
the forge configuration and map the lead, author, reviewer and verifier to
your harness installation IDs. Register those installations in the host's
harness registry and list their IDs in `workflow.harnesses` in
`defaultComposition`. Give the author a box and use a different harness for
verification. An evaluation can set a separate judge with a different model
vendor from its candidates.

Install the pstack composition after the sessions and Git modules and before
the workflow module. This lets pstack use the host's addressing and worktrees
and lets the workflow module register the built-ins it offers.

After restarting the host, use `niwa pstack.roles` to check the bindings and
`niwa workflow.list` to find the pstack built-ins. The first registration runs
in the background, and built-in playbooks are offered ready to run by default.
To gate new playbook versions as candidates instead, pass `gated: true` to
`pstack()` and run the pstack `suite` workflow with a designated fixture
repository and a forge project where the suite may create test branches and
pull requests and exercise the merge policy. In gated mode, the suite promotes
the pinned set only after every scenario passes. Shipping requires a forge that
can verify both the source and target commits atomically when merging. On
GitLab, the merge API checks only the source commit, so the workflow leaves
verified requests open.

## Install from npm

```sh
bun add @niwa-labs/niwa @niwa-labs/niwa-pstack
```

Import `addressingOf` and `pstack` from `@niwa-labs/niwa-pstack` in your
`host.ts`. See the [package guide](packages/pstack/README.md) for the full
TypeScript composition, optional extensions and each playbook.

## Develop from source

Clone the repository and install dependencies with Bun. To develop against
sibling `../niwa` and `../plugins` checkouts before publishing, run
`bun run dev:link` (and `bun run dev:unlink` before committing).

```sh
git clone https://github.com/niwa-labs/niwa-pstack.git pstack
cd pstack
bun install
bun run typecheck
bun run check:boundaries
bun test
bun packages/pstack/scripts/upstream-map.ts check --summary
```

The [upstream snapshot](packages/pstack/upstream) records its source revision
and maps original passages to their corresponding prompts and workflow code.
The map check tracks changes to those passages and compares the prompt files
against what the map assembles.

## Releases

Tagging `v<version>` on `main` triggers [`.github/workflows/release.yml`](.github/workflows/release.yml), which validates boundaries, types, tests, secret scanning, clean-room installation, publishes `@niwa-labs/niwa-pstack` via GitHub Actions OIDC trusted publishing, and creates the GitHub Release from `CHANGELOG.md`.

## License

Niwa Labs contributions use the [MIT License](LICENSE). The upstream material
retains [its original MIT notice](packages/pstack/upstream/LICENSE). The npm
package includes both notices.

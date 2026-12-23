## Establish scope

- Distinguish local builds, development candidates, dual-architecture macOS candidates, and public Releases. Candidate preparation does not authorize tags, publication, or repository visibility changes. Continue under existing explicit authorization; otherwise finish the reviewable candidate before requesting approval of its version, commit, and archives.
- Inspect branch, commit, staged and unstaged changes. Use isolation when the shared checkout is changing and record the baseline and patches. Preserve user changes and exclude real logs, credentials, and private material.
- Read source Node requirements from engines.node, bundled runtime identity from scripts/github-release.ts. Install using the lockfile.
- After a GitHub account or repository rename, verify the canonical remote identity and align origin, package metadata, installers, updater, release-copy generation, and public links before the next candidate. Check existing immutable Releases and public install/update routes under the new identity; redirects alone do not establish raw-file access or attestation validity. Preserve historical evidence and never rewrite published assets.
- Use release:prepare for version changes across manifests, current release docs, bilingual records, and license inventory. Preparation, commits, tags, Releases, and repository visibility are separate actions.

## Existing entries

| Goal | Entry | Evidence scope |
|---|---|---|
| Prepare version | `corepack pnpm release:prepare -- --version <version>` | Updates versions, current release docs, named bilingual records, and licenses; no commit/tag/publication |
| Check preparation | `corepack pnpm release:prepare -- --check` | Fast version, pairing, license, and diff checks; not full release acceptance |
| Generate Release notes | `corepack pnpm release:notes -- --set <release-set.json> --output <notes.md>` | Produces the canonical English body from reviewed user impact plus verified version, source, targets, and comparison facts |
| Pre-tag remote preflight | `corepack pnpm release:preflight -- --version <version>` | Requires current root READMEs, a clean `main`, exact `origin/main`, no existing tag/Release, a public unarchived repository, and successful CI for the exact commit; no mutation |
| Publish end to end | `corepack pnpm release:publish` | Uses root version; synchronizes/checks/commits/pushes, waits exact-source CI, reuses its verified archives, tags/publishes and verifies public install/update |
| Local build | `corepack pnpm build` | Builds protocol, core plugins, capability plugins and CLI |
| Source-only checks | `corepack pnpm test:repo` | Script tests without dist; CI checks repository tools on Ubuntu and macOS |
| Startup probe without scanning | `corepack pnpm release:probe` | Checks Harness contract discovery from the bundled CLI without creating product data; requires built dist/ |
| Full release gate | `corepack pnpm release:check` | Source rules and platform assumptions first; then build, types, contracts, product tests, and licenses |
| Focused install candidate | `corepack pnpm release:verify-install` | Builds the current target, checks types/repository rules/update regressions, and packages/tests installation and upgrade; no publication or full release signoff |
| Local candidate | `corepack pnpm github:pack -- --current-platform` | Packs and extracts the local archive, checksums, and release-set; no upload |
| Dual-architecture macOS candidate | `corepack pnpm github:pack -- --native-dir <artifacts>` | Validates matching versions, commits, runtimes and notices before packing; no upload |
| Native export | `corepack pnpm native:export` | Exports the Node runtime, licenses, version, commit and hashes |

Packing runs release:check by default. Use --reuse-build only after gates passed on exactly the same source; fingerprint validation still applies. The focused install entry uses it after its scoped checks for candidate diagnosis, while public releases still require the full gate. Rebuild after source, lockfile, release-script, or manifest changes. If local Node lacks its distributed LICENSE, pass --runtime-license with the official license for the bundled runtime; CI setup-node should provide it. The project MIT license cannot replace Node's license.

## Review failure-class coverage before release

Follow the [failure investigation rules](../../../../docs/development/workflow.en.md#failure-investigation) before expensive platform runs. Review the following independent regressions when changing the corresponding fixtures or tools; a local pass does not establish another operating system's behavior.

| Assumption | Regression owner |
|---|---|
| Retired entry points stay removed | [Delivery boundary checks](../../../../scripts/check-delivery.test.ts) |
| Separate user CLI and Codex plugin archives | [Archive verification](../../../../scripts/verify-github-release.ts) and [Native checks](../../../../scripts/verify-codex-release.ts) |

Run source-only checks first. Let exact-source CI establish all operating systems, product flows, and archive installation/upgrade before publication. Publish those verified archives through the [primary publication entry](publication.md), and resume verified stages and downloads after external transport failures rather than rebuilding or replacing identities. Keep evidence in external reports and CI; do not add a second release ledger.

## Verify candidates

1. Run the scoped entry with locked dependencies in isolation. For failures, follow the [failure investigation rules](../../../../docs/development/workflow.en.md#failure-investigation) across all matching CI and release entries before another platform run; never bypass gates.
2. Inspect dist/github/release-set.json, SHA256SUMS, and every archive against the target and payload definitions in scripts/native-platforms.ts and scripts/github-release.ts. Check release.json and project, dependency, and runtime notices.
3. Check the CLI and Codex plugin archives independently on each target. For Native, verify the runtime, capabilities and static diagnosis with no history or model sessions. Distinguish archive extraction from the CI installation check with `--codex`, which repeats installation and verifies plugin registration without a user CLI install.
4. `verify-github-release.ts` uses the bundled runtime for version checks, offline `wombat system doctor`, Harness contract discovery and invalid requests in a temporary installation. Verify that doctor reports the missing launcher with an empty PATH and passes with only the installation's bin directory on PATH.
5. Run scripts/install/install.sh --base-url file://<dist/github> into a repository-external prefix. Verify the managed marker, version directory, current.txt, launcher, and empty-PATH operation. Verify each archive on its matching Mac architecture.
6. plugins/maintenance/tests/update.test.ts covers check-only, size/hash, archive safety, and atomic switching with a simulated Release. For upgrade acceptance, install the preceding release in a temporary prefix, update to the candidate and verify that the current pointer switches while the previous version and Agent configuration remain intact. After publication, run `wombat system update --check` for a stable release. For a preview, add `--version VERSION` with the published version and verify the returned version.
7. Report archive paths, size, SHA-256, source commit, verified platforms, and omissions. Changed archives or rebuilds invalidate previous hash/install evidence.

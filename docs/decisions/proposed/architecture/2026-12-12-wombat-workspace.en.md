# Decision Note: Dedicated per-project Wombat workspace

[中文](2026-12-12-wombat-workspace.md) | English

Status: proposed

## Problem

Wombat currently scatters local runtime state across flat, hash-named directories under `$WOMBAT_DATA_HOME` (`changes-v2/<uuid>.json`, `evaluations-v1/<uuid>.json`, `lessons-v1/<sha256>.json`). While convenient for programmatic lookup, this layout creates four problems: humans cannot easily inspect, edit, or back up Cases, fixtures, and lessons per project; newly planned regression suites (`suites`) and local HTML review reports (`reports`) lack a unified per-project home; resetting or exporting one project's Wombat state is cumbersome; and as Wombat evolves toward an independent workspace-improvement agent and local workbench, it needs a readable, isolated home that never pollutes the target repository's Git tree. This sub-decision builds on the [Harness RSI application architecture](2026-12-09-harness-rsi-application-architecture.en.md) and owns the storage boundary referenced by the [evaluation Case technical design](2026-12-12-evaluation-cases-design.en.md).

## Proposal

Give each target project a one-to-one external **Wombat workspace** outside the target repository to hold human-readable, reusable project-level Wombat assets, while keeping existing runtime directories backward-compatible for incremental migration.

### Path mapping and directory layout

Add a `wombatWorkspace(project)` resolver in `engine/src/infra/workspace-files.ts`. Normalize the target project root via `realpathSync(project)` and map it to `$WOMBAT_DATA_HOME/workspaces/<project-slug>-<sha256(project).slice(0,12)>/`, where `<project-slug>` is a sanitized ASCII prefix derived from the project directory basename (falling back to `workspace`) and the 12-character hex digest prevents collisions between identically named folders. Create workspace directories with mode `0o700`, write files via `atomicWrite(..., 0o600)` under `withWorkspaceLock`, and enforce in `outsideProject()` that the entire `workspaces` root stays outside the target project in accordance with the [privacy rules](../../../reference/privacy.en.md) so the project Git tree remains untouched.

```text
$WOMBAT_DATA_HOME/workspaces/<project-slug>-<shortHash>/
├── workspace.json
├── cases/
│   ├── index.json
│   └── <case-slug>-<id8>.json
├── fixtures/
│   └── <caseId>/
├── suites/
│   └── <suiteRunId>.json
├── sessions/
│   └── <sessionId>.jsonl
└── reports/
    └── <reportId>.html
```

Each path owns a single responsibility:

- `workspace.json`: Versioned metadata (`version: 1`, absolute target `project` path, `createdAt`, workspace identifier) with room for host preferences and future migration pointers. Reads verify `project` identity and reject damaged or unsupported versions without overwriting or deleting user files.
- `cases/`: Holds a `sha256`-verified `index.json` alongside formatted, human-readable single-Case files for inspection, manual tuning, or private backup.
- `fixtures/`: Holds opt-in frozen micro-fixtures so cross-model comparisons remain reproducible after repository refactors.
- `suites/`: Holds regression suite plans, process leases, per-Case checkpoints, and comparison matrices.
- `sessions/`: Holds branching JSONL session logs and pending approval gates for the [Wombat domain Agent runtime](2026-12-12-wombat-agent-runtime.en.md) so standalone and embedded host flows resume across restarts and compactions.
- `reports/`: Holds offline single-file HTML review reports produced under [local static review report](2026-12-12-local-review-report.en.md), consuming data from the same Wombat workspace.

### Incremental compatibility with existing local stores

Adopt new assets first while preserving existing stores intact:

1. Newly introduced Case assets (`cases/`), frozen fixtures (`fixtures/`), regression suites (`suites/`), Agent session logs (`sessions/`), and local review pages (`reports/`) write directly into the project's Wombat workspace.
2. Existing flat directories (`changes-v2/`, `evaluations-v1/`, `skill-evaluations-v1/`, `lessons-v1/`, `explorations-v1/`, `reflections-v1/`, `blind-reviews-v1/`) keep their current paths and contracts unchanged so historical receipts, archived revisions, and recovery flows remain unbroken.
3. Future consolidation can reserve `lessons/` and `runs/` under the same workspace with an explicit, idempotent migration tool that verifies migrated data before retiring legacy copies.

### Privacy boundary and explicit sharing

A Wombat workspace is private local storage by default and never writes unredacted content into the target repository. Teams that want to share sanitized Cases or lessons use an explicit sanitized export command guarded by path and credential checks to write to a user-chosen path (such as the project repo or a separate private repo).

## Alternatives considered

- **Placing `.wombat/` inside the target project repository**: Risks committing private prompts, conversation excerpts, corrections, or trial artifacts into project Git history, conflicting with the [privacy rules](../../../reference/privacy.en.md).
- **Single multi-project vault directory**: Loses strict one-to-one binding with the target project's canonical path, increasing cross-project confusion, lock contention, and permission ambiguity; one-to-one directories under `$WOMBAT_DATA_HOME/workspaces/` still let users browse all project workspaces in one place.
- **Big-bang migration of all legacy runtime directories**: Widens blast radius and risks breaking historical receipts, undo verification, and interrupted-run recovery; incremental adoption keeps existing flows safe while unlocking the new layout immediately.

## Acceptance criteria

1. `wombatWorkspace(project)` deterministically resolves and initializes `$WOMBAT_DATA_HOME/workspaces/<project-slug>-<shortHash>/` and `workspace.json` from the canonical project path, giving two identically named projects at different paths distinct directories.
2. `outsideProject()` rejects `WOMBAT_DATA_HOME` or symlinked paths inside the target project; workspace directories and files enforce `0o700` and `0o600` permissions and never write into the target project repository.
3. Damaged or unsupported future-version `workspace.json` files fail with `INVALID_RECORD` without overwriting or deleting existing user data.
4. New `cases/`, `fixtures/`, `suites/`, `sessions/`, and `reports/` operate inside the dedicated workspace while existing `changes-v2`, `evaluations-v1`, `skill-evaluations-v1`, `lessons-v1`, `explorations-v1`, and `reflections-v1` read and recovery regression tests continue to pass.

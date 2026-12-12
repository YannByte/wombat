# Decision Note: Technical design for lightweight evaluation Cases and regression suites

[中文](2026-12-12-evaluation-cases-design.md) | English

Status: proposed

## Problem

The [lightweight evaluation Case assets and regression suites](../product/2026-12-12-evaluation-cases.en.md) proposal defines a small, organically grown regression layer that reuses the existing isolated evaluation kernel. Implementing it without breaking module boundaries (`protocol/` → `engine/` → `cli/` → `plugin/`) or [privacy rules](../../../reference/privacy.en.md) requires five concrete technical decisions: module ownership and storage layout, integration with existing `evaluation_plan` and `skill_evaluate`, input drift (`stale`) detection and fixture handling, tool-free drafting isolation, and resumable suite orchestration for model upgrades and Harness pruning.

## Proposal

### Module ownership and boundaries

Keep the existing four domain modules (`check/`, `change/`, `evaluation/`, `lesson/`) rather than adding a new package or fifth domain, so Cases reuse path safety, criterion validation, and role isolation directly:

| Layer and path | New or updated modules | Responsibility boundary |
|---|---|---|
| `protocol/` | `contracts/workspace.ts`, `contracts/schemas.ts`, generated outputs | Add Case and Suite actions plus `CaseResult` and `SuiteResult` under the existing `harness` method; raise `skill_evaluate.cases` limit from `8` to `24`; add `drafter` to `roleAttempt.role`. |
| `engine/src/infra/` | `workspace-files.ts`, `skill-runtime.ts` | Reuse the [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md) resolver; declare capability `harness-evaluation-cases-v1`. |
| `engine/src/domains/evaluation/` | `case-store.ts`, `case-fixtures.ts`, `case-draft.ts`, `suite-record.ts` | Own workspace `cases/` storage and drift checks, `fixtures/` micro-fixture storage, tool-free `case_draft` prompts, and PID-leased `suites/` journals; reuse `safeFile`, `outsideProject`, `Criterion` validation, and `advise`. |
| `engine/src/application/` | `suites.ts`, `harness.ts` | `suites.ts` composes `evaluationAction`, `evaluateSkill`, `candidateForEvaluation`, and `case-store` through public domain entries to run budget previews, sequential execution, cross-condition aggregation, and recovery; `harness.ts` routes new actions. |
| `plugin/` | `package.json`, `references/evaluation.md` | Declare `harness-evaluation-cases-v1`; carry Case and suite workflow guidance in `references/evaluation.md` until [Wombat domain Agent runtime](2026-12-12-wombat-agent-runtime.en.md) consolidates orchestration behind the thin host bridge. |

```mermaid
flowchart LR
    Entry["Skill / CLI (harness)"] --> App["application/suites.ts"]
    App --> Store["domains/evaluation/case-store.ts (workspaces/.../cases)"]
    App --> Draft["domains/evaluation/case-draft.ts (advise)"]
    App --> Eval["domains/evaluation (evaluation_plan / run / skill_evaluate)"]
    App --> Change["domains/change (candidateForEvaluation)"]
    App --> SuiteLog["domains/evaluation/suite-record.ts (workspaces/.../suites)"]
    Eval --> Host["hosts/{codex,claude-code}"]
```

### Data model and workspace persistence

Case assets, micro-fixtures, and suite journals persist under `cases/`, `fixtures/`, and `suites/` inside the [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md), which owns path resolution, permissions, and legacy directory compatibility. This proposal defines the Case schema and privacy-preserving save contract on top of it:

- **Single-Case discriminated union** (`EvaluationCase`, up to 64 cases per workspace; return a pruning hint when active task Cases exceed 15):
  - **Shared fields**: `caseId`, `revision` (content digest), `caseType` (`task` | `skill_trigger`), `project`, `target` (controlled instruction/Skill path or workspace-wide `*`), `title`, `tags` (up to 8, such as `smoke` or `model-upgrade`), `origin` (`manual` | `evaluation` | `skill_evaluation` | `correction` | `draft`), `provenance` (optional `evaluationId` or `source`), `status` (`active` | `archived`), `createdAt`, `updatedAt`.
  - **Task Case (`caseType: 'task'`)**: `prompt` (≤ 8192 chars), `inputMode` (`workspace_ref` | `frozen_fixture`), `inputs` (up to 32 `{ path, sha256, executable, fixtureKey? }` items), `criteria` (recommended 1 to 3 core criteria, hard cap matching existing 1 to 8 `command` / `artifact` / `content` rules), and optional `blind`.
  - **Skill trigger Case set (`caseType: 'skill_trigger'`)**: `target` must be a native `SKILL.md` path; stores optional context `files` (up to 32 `{ path, sha256 }` refs) and `probes` (1 to 24 `{ id, prompt, kind: 'positive' | 'negative' | 'explicit', split: 'development' | 'holdout' }` entries).
- **Input modes and micro-fixtures**:
  - `workspace_ref` (default): Stores only project-relative paths and digests, keeping storage minimal while tracking live workspace evolution.
  - `frozen_fixture` (opt-in): Copies selected inputs into `fixtures/<caseId>/` inside the Wombat workspace (within the existing 1 MB per-file and 4 MB per-case limits), keeping cross-model comparisons stable even after repository refactors.
- **Privacy-preserving save-from-run**:
  - Saving from a completed task evaluation (`case_save` with `fromEvaluationId`) reads the locally stored `request.prompt`, `plan.inputs`, `plan.criteria`, and `plan.blind` directly from `evaluations-v1/<id>.json` with zero re-entry.
  - Saving from a Skill trigger evaluation keeps `skill-evaluations-v1/` free of raw prompts; callers pass `fromSkillEvaluationId` together with the `probes` text, and the engine verifies `digest(prompt) === promptSha256` for every probe before saving into workspace `cases/`.

### Drift detection (`stale`) and refresh lifecycle

`stale` is computed dynamically at read and plan time without deleting or mutating saved Cases:

1. On `case_list`, `case_get`, and `suite_plan`, re-hash referenced files in `project` via `readRegularBytes` for `workspace_ref` task inputs and `skill_trigger` context `files`, and confirm non-creation `target` presence.
2. When any referenced file is missing or its digest or executable bit changed, report `health: 'stale'` together with `stalePaths`.
3. `suite_run` skips `stale` Cases by default and lists them under `skipped: [{ caseId, reason: 'CASE_STALE', stalePaths }]` so repository refactors are never misreported as Harness `regressed` outcomes.
4. After reviewing the drift, users either run `case_refresh` to re-pin digests (creating a new `revision`) or convert the Case to `frozen_fixture`.

### Protocol actions and suite orchestration

Expose all operations under the existing `harness` method. List queries return bounded metadata summaries (omitting raw prompts) to keep Agent context small:

| Action | Stage | Key inputs and behavior |
|---|---|---|
| `case_save` / `case_update` / `case_refresh` / `case_archive` | Stage 1 | Maintain workspace `cases/`; support saving from `fromEvaluationId` or drafts; apply the exact path and `criterion` validation used by `createPlan` and return workspace path info. |
| `case_list` / `case_get` | Stage 1 | Filter by `target`, `tags`, `caseType`, and `status`, returning live `health` (`ready` / `stale`); `case_get` loads one full Case on demand. |
| `case_export` | Stage 1 | Opt-in sanitized export. Runs path and credential guards (rejecting personal home paths, credential shapes, and unredacted private text) before writing shareable fixtures to an explicitly chosen path. |
| `case_draft` | Stage 2 | Read-only tool-free `host.advise` (`role: 'drafter'`): `from_correction` drafts a task Case from `source` or a failed trial while excluding `source.path` from snapshot inputs; `from_skill` inspects the target and sibling Skills to draft positive, negative, and explicit probes split across `development` and `holdout`. Never writes to disk. |
| `suite_plan` | Stage 1 | Zero model calls. Locks selected Case revisions and comparison mode, detects host capability gaps upfront (such as `TEXT_DELIVERY_ONLY` for `command` criteria on Claude Code), lists `stale` skips, estimates session count and timeout budget, and persists an immutable `SuitePlan`. |
| `suite_run` / `suite_resume` / `suite_status` | Stage 1 | Idempotent execution keyed by `requestId`; executes each Case via existing `evaluation_plan`/`evaluation_run` and `skill_evaluate`, checkpointing after every Case to workspace `suites/<suiteRunId>.json`. |

### Comparison modes and recovery leases

- **`regression` (target smoke or baseline check)**: Filter 1 to 3 smoke Cases by `target` or `tags` (or the full set) and run under a fixed `(host, model)` alone or against one candidate revision.
- **`model_upgrade` (cross-model comparison)**: Hold the workspace Harness and Cases constant, run isolated trials on `baselineModel` and `candidateModel`, and pair archived trials per `criterion` through existing `compare()` to produce an `improved` / `preserved` / `baseline_passed` / `regressed` / `criterion_failed` / `unconfirmed` matrix.
- **`harness_pruning` (simplification comparison)**: Hold `(host, model)` and Cases constant, comparing the original workspace file against a pruned candidate (`changeId + revision`) via existing `evaluation_plan(mode: 'compare')` and `skill_evaluate`, highlighting preserved passes, regressions, and trigger-rate shifts.
- **Process lease and recovery**: Workspace `suites/<suiteRunId>.json` stores `lease: { id, pid, start, expires }`, matching `EvaluationRun` with `alive(pid)` recovery so crashed workers never stall a suite until full timeout expiry. `suite_resume` skips completed Cases whose archived artifacts remain intact, resumes only pending or interrupted Cases, and stops cleanly with partial results when session or deadline budgets end.
- **Review view and usage aggregation (Stage 3)**: `SuiteResult` aggregates host-reported Token usage directly from underlying `EvaluationTrial` and `roleAttempt` records (reporting task execution Token deltas separately from Wombat review/orchestration overhead and preserving `unavailable` whenever unreported, so the report layer never estimates counts), alongside `effectiveScope`, per-Case comparison matrices, split (`development` / `holdout`) trigger summaries, skip reasons, and trial references (`evaluationId` / `runId` / `trialId`) for [local static review report](2026-12-12-local-review-report.en.md) under workspace `reports/` without a background server.

## Alternatives considered

- **Adding a fifth domain (`engine/src/domains/cases/`)**: Would force cross-domain re-exports of `safeFile`, `Criterion` validation, `readEvaluation`, and `advise` with no meaningful consistency-boundary gain; placing Case storage and drafting inside `domains/evaluation/` with orchestration in `application/suites.ts` stays compact and satisfies `scripts/check-module-boundaries.mjs`.
- **Building a separate parallel sandbox runner for suites**: Duplicates isolation configs, leases, and event parsing while risking host rate limits and local contention; sequentially composing existing `evaluation_run` and `skill_evaluate` with per-Case checkpoints keeps reliability high and leaves room to add bounded concurrency under the same `SuitePlan` contract later.
- **Storing raw prompts inside `skill-evaluations-v1/` to simplify saving**: Violates the existing [privacy rule](../../../reference/privacy.en.md) that Skill evaluation reports exclude prompts; requiring callers to supply probe text verified against `promptSha256` during `case_save` preserves both privacy and tamper resistance.

## Acceptance criteria

1. Generated schemas, types, validators in `protocol/`, and `node scripts/check-module-boundaries.mjs` pass; `skill_evaluate` accepts up to 24 probes and summarizes `development` and `holdout` splits separately.
2. Unit and integration tests cover workspace `cases/` CRUD, saving from a completed `evaluationId`, rejecting invalid `criterion` or escaping paths, lock concurrency, and refusing damaged journals without deleting files, while confirming raw prompts never enter project Git (workspace resolution and legacy store compatibility are qualified under [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md)).
3. Drift tests mutate a `workspace_ref` input and verify `case_list` and `suite_plan` report `stale` with exact `stalePaths`, `suite_run` skips it instead of reporting `regressed`, and `case_refresh` or `frozen_fixture` restores runnable state.
4. End-to-end integration tests with synthetic hosts verify `suite_plan` budget preview and upfront capability gaps, both `model_upgrade` and `harness_pruning` comparison matrices, and PID-leased `suite_resume` recovery after `SIGKILL`.
5. `case_draft` tests verify tool-free read-only isolation, exclusion of `source.path` from suggested snapshot inputs, and zero disk mutations prior to explicit `case_save`.

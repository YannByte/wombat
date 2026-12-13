# Decision Note: Technical design for lightweight evaluation Cases and regression suites

[中文](2026-12-12-evaluation-cases-design.md) | English

Status: proposed

## Problem

The [lightweight evaluation Case assets and regression suites](../product/2026-12-12-evaluation-cases.en.md) proposal defines a small, organically grown regression layer that reuses the existing isolated evaluation kernel. Implementing it in accordance with the [privacy rules](../../../reference/privacy.en.md) requires five concrete technical decisions: module ownership and storage layout, integration with existing `evaluation_plan` and `skill_evaluate`, input drift (`stale`) detection and fixture handling, tool-free drafting isolation, and resumable suite orchestration for model upgrades and Harness pruning.

## Proposal

### Module ownership and boundaries

Under the [core plugin decision](2026-12-13-core-plugins.en.md), Workspace owns Case and Suite definitions, fixtures, drift checks, and tool-free drafting. Evaluation freezes asset versions and owns budget previews, SuiteRun progress, leases, verdicts, and aggregation. It uses the same execution and evaluation services as a single trial.

Expose Case and Suite actions through `harness` with `CaseResult` and `SuiteResult`. Declare `harness-evaluation-cases-v1`, add `drafter` to `roleAttempt.role`, and raise the `skill_evaluate.cases` limit from 8 to 24. The main Skill presents these operations through the public entry.

### Data model and workspace persistence

Under the [Storage decision](2026-12-13-workspace-storage.en.md), each Case and Suite has its own YAML file. The file supplies `id` as `caseId`, its content determines `revision`, and the workspace supplies `project`. Evaluation freezes the definitions used for a run and records progress in `workspace.db`.

- **Single-Case discriminated union** (`EvaluationCase`, up to 64 cases per workspace; return a pruning hint when active task Cases exceed 15):
  - **Shared fields**: `id`, `caseType` (`task` | `skill_trigger`), `target` (controlled instruction/Skill path or workspace-wide `*`), `title`, `tags` (up to 8, such as `smoke` or `model-upgrade`), `origin` (`manual` | `task` | `evaluation` | `skill_evaluation` | `correction` | `draft`), `provenance` (exact execution record, evaluation, or correction reference when derived from a source), `status` (`active` | `archived`), `createdAt`, `updatedAt`.
  - **Task Case (`caseType: 'task'`)**: `prompt` (≤ 8192 chars), `inputMode` (`workspace_ref` | `frozen_fixture`), `inputs` (up to 32 `{ path, sha256, executable, fixtureKey? }` items), `criteria` (recommended 1 to 3 core criteria, hard cap matching existing 1 to 8 `command` / `artifact` / `content` rules), and optional `blind`.
  - **Skill trigger Case set (`caseType: 'skill_trigger'`)**: `target` must be a native `SKILL.md` path; stores optional context `files` (up to 32 `{ path, sha256 }` refs) and `probes` (1 to 24 `{ id, prompt, kind: 'positive' | 'negative' | 'explicit', split: 'development' | 'holdout' }` entries).
- **Input modes and micro-fixtures**:
  - `workspace_ref` (default): Stores only project-relative paths and digests, keeping storage minimal while tracking live workspace evolution.
  - `frozen_fixture` (opt-in): Copies selected inputs into `fixtures/<caseId>/` inside the Wombat workspace (within the existing 1 MB per-file and 4 MB per-case limits), keeping cross-model comparisons stable even after repository refactors.
- **Privacy-preserving save-from-run**:
  - To save a real task, Workspace retains the selected execution record reference and extracts the task, permitted inputs, and independent criteria separately. Use faulty deliverables for analysis only. Never infer expected answers from them. A correction can establish a criterion without automatically adding its text to trial inputs. Save an independently editable Case after user approval.
  - To save a completed task evaluation, the caller of `case_save` uses `fromEvaluationId` to request source verification from Evaluation. It obtains an authorized snapshot of `request.prompt`, `plan.inputs`, `plan.criteria`, and `plan.blind`. Under the [core plugin service contracts](2026-12-13-core-plugins.en.md), Workspace creates a Case from the snapshot and source reference. Workspace does not read evaluation storage directly. Users enter the information only once.
  - To save a Skill trigger evaluation, the caller supplies `fromSkillEvaluationId` and the original `probes` text. Evaluation checks `digest(prompt) === promptSha256` for each probe against the source record. After verification the caller passes authorized materials to Workspace for storage. Evaluation records still exclude raw prompts.

### Drift detection (`stale`) and refresh lifecycle

`stale` is computed dynamically at read and plan time without deleting or mutating saved Cases:

1. On `case_list`, `case_get`, and `suite_plan`, re-hash referenced files in `project` via `readRegularBytes` for `workspace_ref` task inputs and `skill_trigger` context `files`, and confirm non-creation `target` presence.
2. When any referenced file is missing or its digest or executable bit changed, report `health: 'stale'` together with `stalePaths`.
3. `suite_run` skips `stale` Cases by default and lists them under `skipped: [{ caseId, reason: 'CASE_STALE', stalePaths }]` so repository refactors are never misreported as Harness `regressed` outcomes.
4. After reviewing the drift, users either run `case_refresh` to re-pin digests (creating a new `revision`) or convert the Case to `frozen_fixture`. Frozen plans remain unchanged.

### Protocol actions and suite orchestration

Expose all operations under the existing `harness` method. List queries return bounded metadata summaries (omitting raw prompts) to keep Agent context small:

| Action | Stage | Key inputs and behavior |
|---|---|---|
| `case_save` / `case_update` / `case_refresh` / `case_archive` | Stage 1 | Maintain workspace `cases/`. Save selected real tasks, completed evaluations, manual input, or drafts. Workspace validates paths and each `criterion` under the same rules as plan creation before saving and returns the workspace location. |
| `case_list` / `case_get` | Stage 1 | Filter by `target`, `tags`, `caseType`, and `status`, returning live `health` (`ready` / `stale`); `case_get` loads one full Case on demand. |
| `case_export` | Stage 1 | Opt-in sanitized export. Runs path and credential guards (rejecting personal home paths, credential shapes, and unredacted private text) before writing shareable fixtures to an explicitly chosen path. |
| `case_draft` | Stage 2 | Read-only tool-free `host.advise` (`role: 'drafter'`): `from_correction` drafts a task Case from `source` or a failed trial while excluding `source.path` from snapshot inputs; `from_skill` inspects the target and sibling Skills to draft positive, negative, and explicit probes split across `development` and `holdout`. Never writes to disk. |
| `suite_plan` | Stage 1 | Zero model calls. Freezes the Suite definition, resolved Case membership and versions, approved inputs, fixtures, and comparison mode, detects host capability gaps upfront (such as `ISOLATED_EXECUTION_UNAVAILABLE` for trials on Claude Code and DSH), lists `stale` skips, estimates session count and timeout budget, and persists an immutable `SuitePlan`. |
| `suite_run` / `suite_resume` / `suite_status` | Stage 1 | Idempotent execution keyed by `requestId`; executes each Case via existing `evaluation_plan`/`evaluation_run` and `skill_evaluate`, committing a checkpoint to `workspace.db` after every Case. |

### Comparison modes and recovery leases

- **`regression` (target smoke or baseline check)**: Filter 1 to 3 smoke Cases by `target` or `tags` (or the full set) and run under a fixed `(host, model)` alone or against one candidate revision.
- **`model_upgrade` (cross-model comparison)**. Hold the workspace Harness and Cases constant. Run trials on `baselineModel` and `candidateModel` and retain verdicts and evidence by criterion.
- **`harness_pruning` (simplification comparison)**: Hold `(host, model)` and Cases constant, comparing the original workspace file against a pruned candidate (`changeId + revision`) via existing `evaluation_plan(mode: 'compare')` and `skill_evaluate`, highlighting preserved passes, regressions, and trigger-rate shifts.

Comparison modes freeze case purposes, repetitions, and aggregation rules under the [evaluation model](2026-12-13-evaluation-model.en.md). Budget previews include remaining repetitions and required reviews for each version. SuiteRun links child runs by case and repetition number. Show criterion verdicts, case changes, and overall coverage separately. Keep skipped `stale` cases on the planned list and report missing required cases. A single version yields measurements only.

- **Process lease and recovery.** SuiteRun and EvaluationRun share the [storage lease](2026-12-13-workspace-storage.en.md) and [evaluation recovery rules](2026-12-13-evaluation-model.en.md). Takeover can proceed promptly after process exit. `suite_resume` checks completed material by child run reference and repetition number, then fills only unfinished steps. Retain partial results and list gaps when session or active time limits are reached.
- **Review view and usage aggregation (Stage 3)**: `SuiteResult` aggregates host-reported Token usage directly from underlying `EvaluationTrial` and `roleAttempt` records (reporting task execution Token deltas separately from Wombat review/orchestration overhead and preserving `unavailable` whenever unreported, so the report layer never estimates counts), alongside `effectiveScope`, per-Case comparison matrices, split (`development` / `holdout`) trigger summaries, skip reasons, and trial references (`evaluationId` / `runId` / `trialId`) for [local static review report](2026-12-12-local-review-report.en.md) under workspace `reports/` without a background server.

## Alternatives considered

- **Adding a fifth domain (`engine/src/domains/cases/`)**: Would force cross-domain re-exports of `safeFile`, `Criterion` validation, `readEvaluation`, and `advise` with no meaningful consistency-boundary gain; placing Case storage and drafting inside `domains/evaluation/` with orchestration in `application/suites.ts` stays compact and satisfies `scripts/check-module-boundaries.mjs`.
- **Building a separate parallel sandbox runner for suites**: Duplicates isolation configs, leases, and event parsing while risking host rate limits and local contention; sequentially composing existing `evaluation_run` and `skill_evaluate` with per-Case checkpoints keeps reliability high and leaves room to add bounded concurrency under the same `SuitePlan` contract later.
- **Storing raw prompts in trigger evaluation records to simplify saving**: Violates the existing [privacy rule](../../../reference/privacy.en.md) that Skill evaluation reports exclude prompts; requiring callers to supply probe text verified against `promptSha256` during `case_save` preserves both privacy and tamper resistance.

## Acceptance criteria

1. Generated schemas, types, validators in `protocol/`, and `node scripts/check-module-boundaries.mjs` pass; `skill_evaluate` accepts up to 24 probes and summarizes `development` and `holdout` splits separately.
2. Unit and integration tests cover workspace `cases/` CRUD, saving from a completed `evaluationId`, rejecting invalid `criterion` or escaping paths, lock concurrency, and refusing damaged journals without deleting files, while confirming raw prompts never enter project Git. Verify isolation under the [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md) decision. Use a monthly report with missing details to verify that the faulty output and correction text stay out of trial inputs and that editing the Case leaves its source unchanged.
3. Drift tests mutate a `workspace_ref` input and verify `case_list` and `suite_plan` report `stale` with exact `stalePaths`, `suite_run` skips it instead of reporting `regressed`, and `case_refresh` or `frozen_fixture` restores runnable state.
4. End-to-end integration tests with synthetic hosts verify `suite_plan` budget preview and upfront capability gaps, both `model_upgrade` and `harness_pruning` comparison matrices, and PID-leased `suite_resume` recovery after `SIGKILL`. When a required case is skipped or some repetitions are interrupted, verify that completed results remain visible and the summary makes no claim of overall improvement.
5. `case_draft` tests verify tool-free read-only isolation, exclusion of `source.path` from suggested snapshot inputs, and zero disk mutations prior to explicit `case_save`.

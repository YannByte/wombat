# Decision Note: Lightweight evaluation Case assets and regression suites

[中文](2026-12-12-evaluation-cases.md) | English

Status: proposed

## Problem

Under the current [Harness RSI plan](2026-11-20-harness-improvement.en.md), both task evaluation (`evaluation_plan`) and Skill activation evaluation (`skill_evaluate`) require callers to pass prompts, selected input files, acceptance criteria, or trigger cases ad hoc on every request. Task evaluation binds a single prompt per plan, while Skill trigger evaluation omits raw prompts from saved reports for privacy and caps each run at eight cases. Without reusable Case assets or regression suites, users face high cold-start friction every time they test an edit and cannot retain real failures as a regression pack. This blocks two core workflows: checking whether existing workspace Harness rules still help after a model upgrade, and verifying whether pruning or simplifying instructions or Skills improves or regresses outcomes.

## Proposal

Introduce a lightweight workspace-scoped evaluation Case asset layer and tiered regression runner that stays small, grows organically from real work, and reuses the existing isolated evaluation engine rather than building a heavyweight general-purpose dataset platform.

### Dedicated Wombat workspace and privacy boundary

Evaluation Cases, micro-fixtures, regression suite results, and local review pages live in the [dedicated per-project Wombat workspace](../architecture/2026-12-12-wombat-workspace.en.md) outside the target repository (following the [privacy rules](../../../reference/privacy.en.md)). They stay out of project Git by default; only an explicit sanitized export writes shareable fixtures into the repository.

- **Task regression Case**: Stores a minimal four-part record: task prompt, minimal selected input file list or small fixture (reusing the sandbox limits of up to 32 files and bounded bytes), recommended one to three (capped at eight) `improve` or `preserve` criteria (plus optional blind dimensions), and target bindings (`target`) with tags such as `smoke` or `model-upgrade`.
- **Skill trigger Case set**: Groups `positive`, `negative`, and `explicit` prompts per target Skill with explicit `development` and `holdout` splits. Raise the per-run `skill_evaluate` case limit above eight so tuning and holdout evaluation fit cleanly in one saved set.
- **Bounded size and drift detection**: Recommend 5 to 15 high-signal core task Cases per workspace to prevent dataset bloat. Record digests for referenced workspace files; when refactoring alters a dependency or breaks a command entry, mark the Case `stale` for review instead of reporting a false behavioral regression.

### Three low-friction Case sources

Avoid asking users to author datasets from scratch. Grow Cases from normal workflows, requiring explicit confirmation before saving any draft:

1. **Save from a completed run**: Save any completed `evaluation_run` or `skill_evaluate` directly as a reusable Case with zero re-authoring.
2. **Draft from a real failure or correction**: Use the existing tool-free role channel to draft a task Case from a user-selected failure or correction source (`source`), separating `improve` and `preserve` criteria and trimming unrelated context for quick user review.
3. **Draft Skill trigger prompts**: Inspect the target `SKILL.md` and neighboring workspace Skills to draft direct positives, indirect-intent positives, and easily confused sibling negatives, letting the user filter and assign them to `development` and `holdout` splits.

### Tiered execution and comparison modes

Add a thin suite orchestrator (`suite_run`) over existing `evaluation_plan`, `evaluation_run`, and `skill_evaluate` primitives. Always preview planned session count, time budget, and scope before running:

- **Target-scoped smoke runs (1 to 3 Cases)**: Filter by `target` when editing a single instruction rule or Skill to keep latency and token cost low.
- **Regression suite comparisons (5 to 15 Cases)**: Support two primary comparison modes: **model upgrade comparison** (same Cases and Harness on an older versus newer fixed model, comparing pass rates and task execution Token efficiency) and **Harness pruning comparison** (same Cases and model on the full versus simplified Harness to identify rules that have become redundant, harmful, or needlessly Token-heavy). Follow the usage rules in the [Harness RSI plan](2026-11-20-harness-improvement.en.md) to keep target task Token deltas separate from Wombat orchestration and review overhead, marking unreported counts as unavailable.

### Incremental delivery stages

- **Stage 1 (Wombat workspace, Case store, and suite execution)**: Add the external per-project Wombat workspace (`cases/`, `fixtures/`, `suites/`), save-from-run, a higher Skill trigger case limit, and a thin `suite_run` aggregator over the existing isolated runtime.
- **Stage 2 (AI-assisted Case drafting)**: Reuse the tool-free `advise` channel to draft task Cases and Skill trigger prompts, keeping explicit review before persistence.
- **Stage 3 (Workspace review page and staleness hygiene)**: Generate local HTML review pages under `reports/` showing cross-model and pruning comparison matrices, alongside `stale` refresh prompts and archive suggestions for consistently non-discriminating Cases.

## Alternatives considered

- **General-purpose heavyweight Eval platform (hundreds of golden cases, custom assertion DSL, CI matrix)**: Authoring and maintenance overhead does not fit per-workspace Harness iteration, where a handful of real failure Cases capture most actionable regression signal.
- **Scattering Cases across flat hash-named folders or storing them inside project Git by default**: Flat hash folders are opaque for human inspection, editing, backup, and local review pages, while storing raw Cases in project Git conflicts with the [privacy rules](../../../reference/privacy.en.md). An external one-to-one Wombat workspace with opt-in sanitized export solves both.
- **Running the full workspace suite automatically on every edit**: Unbounded session count and token cost discourage regular verification. Target-scoped filtering and upfront budget previews keep execution predictable.

## Acceptance criteria

1. Wombat creates a dedicated external one-to-one Wombat workspace per target project and saves completed task evaluations or Skill trigger sets under `cases/` without leaking raw prompts or private fixtures into project Git or public build artifacts, while keeping existing local runtime directories compatible.
2. Skill trigger evaluation supports larger saved sets beyond eight cases and replays them across candidate revisions while reporting `development`, `holdout`, and unconfirmed results separately.
3. Users can run target-scoped smoke checks as well as cross-model and Harness-pruning suite comparisons over saved task Cases, with an upfront budget preview and per-case aggregation of improved, preserved, regressed, and unconfirmed outcomes alongside host-reported task execution Token deltas and separately itemized Wombat overhead (marked unavailable rather than estimated when unreported).
4. AI-drafted task Cases and Skill trigger sets require explicit user confirmation before storage and never edit workspace files or Harness configurations automatically.
5. When workspace files referenced by a saved Case change, digest verification marks the Case `stale` rather than reporting a false Harness regression.

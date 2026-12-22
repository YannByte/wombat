# Decision: Execute CLI tasks by default and apply revisions explicitly

[中文](2026-12-22-cli-workflow.md) | English

Status: implemented

## Problem

Workspace maintainers and Skill authors want to diagnose problems, improve settings or test a candidate. A separate resume step exposes internal planning states. Hiding evidence and write scope to shorten help makes adoption harder to judge.

## Decision

The original decision assumed [CLI-only delivery](../../proposed/architecture/2026-12-17-cli-only.en.md). The [Host Native proposal](../../proposed/architecture/2026-12-22-host-native.en.md) and [product requirements](../../proposed/product/2026-12-22-goal-driven-improvement.en.md) supersede this restriction. The standalone CLI keeps the following workflow and [caller authorization](../../proposed/architecture/2026-12-18-noninteractive-execution.en.md). This decision replaces the separate confirmation before each trial in [single-run review](../../proposed/product/2026-12-20-run-review.en.md). Its review scope, evidence requirements and optional offline snapshot proposal still apply.

### Start with the goal

- Diagnosis, improvement and candidate comparison have independent entry points. Diagnosis checks configuration locally by default. Select history and model analysis separately. Evaluation checks one version. Comparison checks two. Reports lead with adoption risks.
- The existing `improve` command uses Rules for explicit static repair, Suggest for a goal alone and Quick by default for a task case. Full requires explicit selection. The [goal-driven proposal](../../proposed/product/2026-12-22-goal-driven-improvement.en.md) supersedes the use of these defaults for user tiers or conversation routing. Stop when required verification is unavailable. Keep the requested standard.
- With sufficient inputs, permissions and budget, one command plans and runs in isolation. Return missing choices, materials or current-session responses to the caller. Only a time slice yield allows automatic continuation. Pausing, canceling a call and stopping a run retain distinct recovery rules.
- `--dry-run` previews known scope, conditions and budget without model calls, trials, project writes or resumable jobs. Recheck on execution. Callers that need a process boundary can explicitly save a plan.
- Apply and undo each require an explicit command. A short reference identifies an object in one project. A revision reference also pins the revision, activation state and applicable verification. References grant no permission. Preserve later edits on conflict.

### Terminal and machine output

Lead with the conclusion, material risks, evidence and one suggested action. Prefer one sentence for each point and keep commands copyable. Group help by task and expose advanced operations on demand. Both languages share facts, stable IDs and error codes. Keep structured output for agents and scripts. People can inspect evidence in the terminal.

Run reports support results, diffs, tasks, evidence, usage and details. Distinguish discovery, actual loading, task outcomes and writes. Identify missing evidence. Association alone cannot prove cause. A shorter file cannot prove token savings.

Help, results and errors follow the [terminal and system language](../../../i18n/product.en.md). A single invocation can override `WOMBAT_LANG` with `--lang`. No additional preferences are stored.

## Alternatives considered

Mandatory preview makes costs visible but adds a step to every run and conflates startup with recovery. Direct execution reduces handoffs and requires callers to bound inputs, models and budgets in advance. Automatic application would expand trial access to project writes, so application remains separate.

## Impact and verification

1. In a temporary project without models, diagnose, repair, review, apply and undo a static change. Preview creates no executable plan. Protect later edits and reject references from other projects.
2. Use synthetic services to test single-command evaluations, comparisons, improvements and suites. Cover denied access, short budgets, recovery and current-session handoff.
3. Check both languages, narrow terminals and automation. Make regressions, missing evidence and revisions discoverable from run summaries. See the [CLI guide](../../../guides/cli.en.md) for operations and limits.

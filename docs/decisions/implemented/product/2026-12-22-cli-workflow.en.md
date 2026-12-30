# Decision: Execute CLI tasks by default and apply revisions explicitly

[中文](2026-12-22-cli-workflow.md) | English

Status: implemented

## Problem

Workspace maintainers and Skill authors want to improve settings or test a candidate. A separate resume step exposes internal planning states. Hiding evidence and write scope to shorten help makes adoption harder to judge.

## Decision

The [single CLI](../../proposed/product/2026-12-24-single-cli.en.md) supersedes the separate Native entry point. [CLI interaction and authorization](../../proposed/product/2026-12-24-cli-authorization.en.md) supersedes any interpretation that permits unconditional model execution. Keep single-command operation, optional preview, separate permission for apply and undo, and [run review](../../proposed/product/2026-11-20-harness-improvement.en.md#run-review).

### Start with the goal

- Use `improve` to propose a revision, `eval` to assess one version and `compare` to compare two.
- With a goal alone, `improve` defaults to Suggest. With a task case, it defaults to Quick. Select Full explicitly.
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

1. In a temporary project, register an edit with `change propose`, review it, apply it and undo it. Verify that previews create no plan and that conflicts and cross-project references are rejected.
2. Use synthetic services to test single-command evaluations, comparisons, improvements and suites. Cover denied access, short budgets, recovery and current-session handoff.
3. Check both languages, narrow terminals and automation. Make regressions, missing evidence and revisions discoverable from run summaries. See the [CLI guide](../../../guides/cli.en.md) for operations and limits.

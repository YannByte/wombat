# Decision Note: Review a run in the CLI and an offline report

[中文](2026-12-20-run-review.md) | English

Status: proposed

## Problem

Developers can see how much shorter a release procedure became. They cannot easily tell if the Agent still verifies installation. The overall pass rate can increase while a required behavior regresses. Skill authors must also distinguish a missed trigger, a task failure after activation and missing load evidence.

The [CLI review decision](../../implemented/architecture/2026-12-19-cli-reporting.en.md) gives summaries, findings and revision diffs separate queries. Scripts can use these queries directly. Human reviewers must match versions, tasks and evidence across queries. They need to trace a result to a change and a change to its related criteria. Then they can keep the original, repeat a test or adopt a revision.

## Proposal

### Entry and scope

Keep the [CLI as the only entry](../architecture/2026-12-17-cli-only.en.md). The first release helps workspace maintainers and Skill authors review one selected run. It covers Harness improvement, Skill improvement and independent evaluation of an existing candidate. Users can run commands directly or ask their current Agent to run them. Checks, improvements and evaluations retain independent entry points.

This proposal would change only the exclusion of single-file HTML output in the CLI review decision. Users could request a local, read-only offline snapshot from the CLI. Terminal text, JSON and the snapshot use the same committed results and verdicts. Keep existing queries and public identifiers. The [rejected separate report contract](../../rejected/architecture/2026-12-12-local-review-report.en.md) stays rejected. Exclude persistent servers, cross-project dashboards and automatic publication.

### From plan to decision

1. Before trials, show the goal, behaviors to preserve, editable files and read-only dependencies. Show the scope of material sent to model services, execution and review conditions, and budget. Without a Case, users can draft one or request only a proposal. The [CLI workflow](../../implemented/product/2026-12-22-cli-workflow.en.md) replaces mandatory plan confirmation with optional preview.
2. During execution, show the current step, budget used and available actions. After interruption, retain completed evidence and indicate whether the run can resume. Do not count work that never started as a failure.
3. Lead the terminal summary with the conclusion, main risk, before and after values, and next action. Users can retrieve a run by ID and open the evidence for a risk directly. Require an explicit run selection after a rerun. Scripts can still read structured results without interaction. Keep the browser closed by default.
4. Users can keep the original, adjust the proposal, repeat tests or review the exact revision in the CLI. Apply and undo require separate explicit authorization. The CLI checks the current workspace, versions and required evidence again. Report file writes, subsequent loads and task outcomes separately. Users can also save [Cases and Suites](2026-12-12-evaluation-cases.en.md) or review and confirm [Lessons](2026-11-20-harness-improvement.en.md).

### Reading order

Keep the project, run, compared versions, verification scope and generation time at the top. Lead with regressions or gaps that affect adoption. Then compare improvement goals and preservation criteria. Show the same next action at the top and bottom. Label application status with the time of the snapshot.

| View | User question | Content |
|---|---|---|
| Results | Which behaviors changed? | On the left, compare criteria, trigger probes or tasks across versions. Show risks first. On the right, show the selected requirement, evidence per repetition, output differences and review rationale. |
| Changes | Which requirement changed? | Show file diffs, proposal reasons and related results. Preserve the selection on return from evidence to the source text. State the source of each association. Stop at the file or revision when no line is known. |
| Exploration | How did the system select the deliverable? | Only for recorded explorations, show directions, trials, composition and selection or the reason for no selection. |
| Conditions | Can users compare the results? | Show inputs, Agent, model, tools, criteria, repetitions, coverage gaps and usage. Separate task execution costs from improvement and review costs. |

On narrow screens, move from the list to details and back to the selected item. Omit irrelevant views. Show missing required evidence in the conclusion and the affected item. For static findings or a Suggest proposal alone, show the problem, diff and verification advice. Claim no behavioral gain.

### Evidence for each scenario

- **Harness improvement.** Quick compares one baseline and one candidate. Ungraded quality criteria stay unconfirmed. Full shows the selected deliverable separately from independent verification of its revision. Only verification bound to that revision can support adoption. Explain why a run selected no deliverable.
- **Skill improvement.** Separate static discovery, natural triggers, false triggers, explicit loads and task output quality. Show separate denominators for positive, negative and explicit probes. Mark task quality as unevaluated after a trigger-only evaluation.
- **Independent evaluation.** Compare the supplied versions directly. Expand each Case to inspect repetitions. Identify improvement goals and preservation criteria. Show incomparable samples and missing pairs separately. Omit exploration when there was no proposal or selection.

Use the evaluation owner's unit and denominator for pass rates. Show planned, executed, conclusive and unconfirmed counts. Show no rate without conclusive outcomes. Mark missing usage as unobserved. Never infer token savings from shorter instructions. Do not claim a time saving when a required step was skipped. An association alone cannot establish cause.

### Offline snapshot limits

Follow the [privacy rules](../../../reference/privacy.en.md). Include only necessary, authorized excerpts and evidence references. Exclude raw logs, credentials and private paths by default. Render external content as inert text. Store the snapshot in the private workspace outside the project. Offline viewing makes no network requests or model calls, executes no project content and offers no apply or undo action.

Bind the snapshot to the run, revision and evidence versions. An old snapshot cannot prove the current file state or grant authority. If generation or opening fails, keep terminal and JSON queries available and explain how to continue. Decide command syntax, browser coverage and snapshot retention during implementation design.

## Alternatives considered

- Keep terminal text and JSON only. This costs the least to maintain but makes it hard to compare long diffs, outputs and repetitions.
- Design separate reports per scenario. Each can emphasize different metrics, but navigation and interpretation of the same evidence can diverge.
- Use a common review layout with optional snapshots. Users can follow the same path to evidence. This requires checks for offline rendering, privacy and stale state.

## Acceptance criteria

1. In a multi-file release workflow, Full selects a package before independent verification. Users can identify the deliverable, related revision and behaviors that still need tests. Selection must imply neither application nor proven improvement.
2. In a Skill example, both correct and false triggers increase. Users can locate the false trigger evidence. Missing load evidence stays unconfirmed. Do not claim better output quality without an output evaluation.
3. In an independent regression run, the overall pass rate increases but three of five trials skip type checks. Users can trace the terminal summary to those repetitions, compare command evidence with the related instruction and return to the Case. An incomplete trace cannot establish omission.
4. Match versions, counts and conclusions across terminal text, JSON and the snapshot for one run. Cover interruption, missing pairs, a zero denominator and missing usage. Review must remain possible without a browser.
5. Open a sample with synthetic sensitive data and executable text offline. Check redaction and verify that no external requests or content execution occur. After a workspace edit, reopen the snapshot and identify the historical version. The CLI rejects stale writes and requires separate authorization for apply and undo.

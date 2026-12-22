# Decision Note: Review a run across interfaces and in an offline report

[中文](2026-12-20-run-review.md) | English

Status: proposed

## Problem

Developers can see how much shorter a release procedure became. They cannot easily tell if the Agent still verifies installation. The overall pass rate can increase while a required behavior regresses. Skill authors must also distinguish a missed trigger, a task failure after activation and missing load evidence.

The [CLI review decision](../../implemented/architecture/2026-12-19-cli-reporting.en.md) gives summaries, findings and revision diffs separate queries. Scripts can use these queries directly. Human reviewers must match versions, tasks and evidence across queries. They need to trace a result to a change and a change to its related criteria. Then they can keep the original, repeat a test or adopt a revision.

## Proposal

### What the user sees first

Answer in the original conversation or terminal. Opening a report is optional. Use only the parts that answer the request.

1. **Recommendation.** Say whether to adopt the revision, keep the original or wait for evidence. Put critical regressions first, even when the overall score improved.
2. **Change.** Show the file and exact before-and-after text. For an untested draft, explain the intended effect without claiming a gain.
3. **Evidence.** Show the relevant task, observed behavior on each version and a link to the supporting record. State any gap that could change the decision.

### Entry and scope

The [Host Native decision](../architecture/2026-12-22-host-native.en.md) supersedes the CLI-only restriction. Review a selected run for Harness improvement, Skill evaluation or independent evaluation of an existing candidate. Users can start in the host, compare through the CLI and review in the original conversation. Retrieve the original evidence by project, revision and run reference without repeating trials on an interface change. The [goal-driven requirements](2026-12-22-goal-driven-improvement.en.md) define how to assess improvement.

Under the [separate CLI decision](../architecture/2026-12-22-native-cli.en.md), the conversation uses `wombat-native` to retrieve saved results. The user CLI queries them independently. Either interface alone can trace a critical regression to the task, repetition and evidence. Show the original wording when the link is known. Label additional host interpretations separately. They cannot change the verified verdict.

Ask users to choose only when the run reference is ambiguous. During execution, show the stage, actual completion counts and available actions. After interruption, retain completed evidence and identify pending work and conditions for recovery. Exclude unexecuted work from failures. Viewing results starts no new trial and opens no browser automatically.

### Example comparison

This example simulates five API changes with three required checks each. Keep the original. The shorter candidate passed one more check overall but skipped three type checks.

| Required check | Original | Shorter candidate | Evidence |
|---|---|---|---|
| Run type checks | 5/5 | 2/5 | Complete command records for repetitions 1, 3 and 5 show no `pnpm typecheck`. |
| Update API documentation | 3/5 | 5/5 | Compare the API descriptions submitted in each repetition. |
| Update examples | 3/5 | 5/5 | Compare the examples with actual parameters in each repetition. |
| Total | 11/15 | 12/15 | Count each check once per repetition. |

Trace the regression to the edit from “must run” to “as needed” in `AGENTS.md`. The same revision also changed test scope. The evidence cannot identify which sentence caused the omissions. Compare a revised candidate with the original and retain the first comparison.

### Reading order

Keep the project, run, compared versions, verification scope and generation time at the top. Lead with regressions or gaps that affect adoption. Then compare improvement goals and preservation criteria. In the offline report, use side-by-side bars on a common scale for comparable results. Include the numerator and denominator for each version and the direction of change. Terminals and conversations can use compact tables. Label application status with the time of the snapshot.

| View | User question | Content |
|---|---|---|
| Results | Which behaviors changed? | On the left, compare criteria, trigger probes or tasks across versions. Show risks first. On the right, show the selected requirement, evidence per repetition, output differences and review rationale. |
| Changes | Which requirement changed? | Show file diffs, proposal reasons and related results. Preserve the selection on return from evidence to the source text. State the source of each association. Stop at the file or revision when no line is known. |
| Exploration | How did the system select the deliverable? | Only for recorded explorations, show directions, trials, composition and selection or the reason for no selection. |
| Conditions | Can users compare the results? | Show inputs, execution sources, context isolation, models, tools, criteria, repetitions and coverage gaps. Separate execution, improvement and review costs within this run. Exclude Native conversation and host subagent usage. |

On narrow screens, move from the list to details and back to the selected item. Omit irrelevant views. Show missing required evidence in the conclusion and the affected item. For static findings or an unverified proposal alone, show the problem, diff and verification advice. Claim no behavioral gain.

### Evidence for each scenario

- **Harness improvement.** Identify the candidate origin and exact revision. Compare the original and candidate. Ungraded quality criteria stay unconfirmed. For selection, separate the selected deliverable from independent verification of its revision. Only verification bound to that revision can support adoption. Explain any missing required selection.
- **Skill improvement.** Separate static discovery, natural triggers, false triggers, explicit loads and task output quality. Show separate denominators for positive, negative and explicit probes. Mark task quality as unevaluated after a trigger-only evaluation.
- **Independent evaluation.** Compare the supplied versions directly. Expand each Case to inspect repetitions. Identify improvement goals and preservation criteria. Show incomparable samples and missing pairs separately. Omit exploration when there was no proposal or selection.

Use the evaluation owner's unit and denominator for pass rates. Show planned, executed, conclusive and unconfirmed counts. Show no rate without conclusive outcomes. Compare observed time and Token usage for the same tasks, conditions and counting rules. Mark missing usage as unobserved. Show known subtotals separately from totals. Never infer token savings from shorter instructions. Do not claim a time saving when a required step was skipped. An association alone cannot establish cause.

### Offline snapshot limits

For offline delivery, this proposal supersedes the exclusion of single-file HTML output in the CLI review decision. Users can request a local, read-only offline snapshot through `wombat`. Native offers a snapshot only when supported. Otherwise, continue the review in conversation without calling the user CLI automatically. Host review, terminal text, JSON and the snapshot use the same committed results and verdicts. Keep existing queries and public identifiers. The [rejected separate report contract](../../rejected/architecture/2026-12-12-local-review-report.en.md) stays rejected. Exclude persistent servers, cross-project dashboards and automatic publication.

Follow the [privacy rules](../../../reference/privacy.en.md). Include only necessary, authorized excerpts and evidence references. Exclude raw logs, credentials and private paths by default. Render external content as inert text. Store the snapshot in the private workspace outside the project. Offline viewing makes no network requests or model calls, executes no project content and offers no apply or undo action.

Bind the snapshot to the run, revision and evidence versions. An old snapshot cannot prove the current file state or grant authority. If generation or opening fails, keep terminal and JSON queries available and explain how to continue. Decide command syntax, browser coverage and snapshot retention during implementation design.

## Alternatives considered

- Keep terminal text and JSON only. This costs the least to maintain but makes it hard to compare long diffs, outputs and repetitions.
- Design separate reports per scenario. Each can emphasize different metrics, but navigation and interpretation of the same evidence can diverge.
- Use a common review layout with optional snapshots. Users can follow the same path to evidence. This requires checks for offline rendering, privacy and stale state.

## Acceptance criteria

1. In a multi-file release workflow, the engine selects a package before independent verification. Users can identify the deliverable, related revision and behaviors that still need tests. Selection must imply neither application nor proven improvement.
2. In a Skill example, both correct and false triggers increase. Users can locate the false trigger evidence. Missing load evidence stays unconfirmed. Do not claim better output quality without an output evaluation.
3. In an independent regression run, the overall pass rate increases but three of five trials skip type checks. Users can trace the terminal summary to those repetitions, compare command evidence with the related instruction and return to the Case. An incomplete trace cannot establish omission.
4. Match revisions, counts, evidence references and verdicts for one run across the Native conversation, JSON from both interfaces, terminal text and the snapshot. Cover interruption, missing pairs, a zero denominator and missing usage. Review must remain possible without a browser.
5. Open a sample with synthetic sensitive data and executable text offline. Check redaction and verify that no external requests or content execution occur. After a workspace edit, reopen the snapshot and identify the historical version. Both interfaces reject stale writes and require separate authorization for apply and undo.
6. Check the example counts in the chart, terminal and conversation. Trace the regression to the original text and three execution records. Return to the task from the file diff. Retain the selection on narrow screens. Show both comparisons after a retest. Keep the original as the baseline.
7. Simulate an exploration with no selection and an interrupted run. Users can distinguish rejection, unexecuted work and missing evidence. Viewing existing results starts no new trial.

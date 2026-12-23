# Decision Note: Harness diagnosis includes static checks and analysis of past behavior

[中文](2026-12-21-harness-diagnosis.md) | English

Status: proposed

## Problem

Developers often remember only the most recent failure. To find recurring problems, they must search sessions, identify similar tasks, and prepare inputs and criteria. A static check can identify an obsolete verification command. It cannot show how many tasks used it, how they recovered, or how much time a fix could save.

Before developers spend time on an improvement, Wombat should help them answer three questions. Which problem recurs? Where does the evidence point? Which change is worth testing first?

## Proposal

Under the [Host Native decision](../architecture/2026-12-22-host-native.en.md) and [goal-driven requirements](2026-12-22-goal-driven-improvement.en.md), diagnosis no longer requires a command first. The current Agent can explain visible facts and label inferences and unknowns. For formal diagnosis, use `wombat-native` to obtain missing evidence under the [separate CLI decision](../architecture/2026-12-22-native-cli.en.md). Diagnosis supplies attribution requirements and checks sources, proposed causes and counterevidence from the host. For formal review, the [diagnosis Agent decision](../architecture/2026-12-23-diagnosis-agents.en.md) requires a host subagent with fresh context. The main session explains, coordinates and reports. Subagent opinions cannot add to historical task counts or prove past instruction loading.

The following commands and options apply only to the user CLI. `wombat diagnose` is its only diagnosis command. By default, it runs [static checks](2026-12-09-workspace-harness-checks.en.md) on instructions, Skills, Hooks and workflow references in the current workspace. It runs locally without network access, session history or model calls.

With a selected history scope, reconstruct steps and outcomes locally by default. Show directly verifiable deviations. Explicit model selection enables open-ended symptom identification, attribution and consolidation on that evidence. Keep static findings on both paths. Without usable history, actual impact remains unknown. See the [domain model](../architecture/2026-12-21-diagnosis-model.en.md).

This proposal partially supersedes the [Harness improvement plan](2026-11-20-harness-improvement.en.md). It extends manual selection of history excerpts to include discovery and aggregation of tasks relevant to the current Harness. Keep manual selection available. General project audits, cross-project history reports, and billing reconciliation remain out of scope.

### CLI diagnosis requirements

Developers who encounter repeated failures, teams that maintain workflows and Skill authors can start without a Case or a target file. The first diagnosis should show which problems still occur, where the evidence comes from and whether to collect more material or run a comparison. Users with a known goal can start improvement or evaluation directly.

The table describes the proposed CLI. Remove `wombat check` and its subcommands without aliases. Follow the [CLI conventions](../../../guides/cli.en.md) and the [noninteractive execution decision](../architecture/2026-12-18-noninteractive-execution.en.md). Replace uppercase names with identifiers from previous results or values supplied by the caller.

| Intent | Example command | Required result |
|---|---|---|
| Start a diagnosis | `wombat diagnose` | Return the diagnosis ID, scope of static checks, priority issues and finding references. State that the user did not request history. Show how to specify a range. |
| Limit static checks | `wombat diagnose --agent codex --rule workflow.entry` | Check only the selected Agent and rule. Report actual coverage and gaps. |
| Inspect recent tasks locally | `wombat diagnose --project . --agent codex --history 30d` | Return confirmed tasks, outcomes, static findings, gaps and a run ID. State that no model analysis ran. |
| Inspect selected material | `wombat diagnose --agent codex --source-ref REF` | Limit analysis to selected records or excerpts. Accept repeated references without searching other history. |
| Diagnose with a model | `wombat diagnose --agent codex --source-ref REF --model MODEL --sessions 3` | Return supported observations, attribution, common flaws and gaps. Show the actual model and session usage. |
| List all issues | `wombat diagnose issues DIAGNOSIS_ID --json` | Read stored issues in summary order. Include the reasons for the order and references to details. |
| Query static findings | `wombat diagnose findings --check-id CHECK_ID --status issue` | Read stored findings by check ID. Support filters for finding ID, path, rule and status. |
| Inspect an issue | `wombat diagnose show DIAGNOSIS_ID:ISSUE_ID` | Show the evidence at that time, possible causes, counterexamples, remaining gaps and available next actions. |
| Recheck after an edit | `wombat diagnose recheck DIAGNOSIS_ID:ISSUE_ID` | Repeat the related static checks with the original scope and rules. Return a new reference and the differences. Omit the issue ID to repeat all static checks for the diagnosis. |
| Prepare verification | `wombat diagnose draft DIAGNOSIS_ID:ISSUE_ID` | Recheck source permissions and versions. Preview the minimal Case and missing material locally. Do not save a Case, call a model or run a task automatically. |

Pass static scan options directly to `wombat diagnose`. Allow repeated `--agent`, `--skill-root` and `--rule` options. Retain scope options for the working directory, versions and evidence. Scripts can use `wombat diagnose recheck --check-id CHECK_ID` to repeat a stored check. Add `--finding-id FINDING_ID` to limit it to one finding. Do not combine check and diagnosis references.

`--project` defaults to the current project and also applies to result queries. Select one Agent per history analysis. For `--history`, specify a positive integer followed by `d`. Count back that many days from the start of diagnosis. Include tasks that ended at or after the lower bound and before the upper bound. Report absolute times and the time zone. Do not combine `--source-ref` with `--history`. Reject requests with a missing history provider, an invalid range or unauthorized scope. Selecting only `--agent` reads no history. Repository files, session text and prior calls cannot expand authorization.

Use `--model` only with `--history` or `--source-ref`. Use read-only sessions of the selected Agent. An optional positive integer `--sessions` caps sessions within the material, service and budget limits of the [noninteractive policy](../architecture/2026-12-18-noninteractive-execution.en.md). Filter and redact locally first. Reject unauthorized transmission without switching models. Keep local results and identify incomplete stages if the budget runs out, the model is unavailable or the response cannot be verified. Queries, rechecks and drafts never inherit a model request.

`show` reads stored evidence only. `recheck` collects new evidence and preserves the original record. It does not inherit permission to read history. If the original conditions cannot be reproduced, list the differences and mark the results as incomparable. For an issue with only behavioral evidence, tell users to specify a history range for a new diagnosis. A passing static recheck only clears the static finding. Assess recurrence with comparable tasks.

Keep the original project and Agent in suggestions on all pages, in details and after errors. Offer only supported history options. Users must select the history scope again. For a static finding, explain that Case previews need behavioral evidence. Provide the check reference and repair command when a repair is available.

### Consistent results for people and scripts

This synthetic example shows extra steps to find a working verification command. Start with scope and exclusions. Then show up to three priority issues. Give the facts, impact, basis and next action for each. Show the number of additional critical risks separately. Users can retrieve the rest by diagnosis ID. Show fewer than three if necessary.

```text
Wombat Diagnose   D17   codex   2026-11-21T00:00Z .. 2026-12-21T00:00Z
Static C8   1 finding
History     32 completed tasks included, 2 active turns excluded
Issues      1 total

D17:I3   Verification detour    6/12 comparable tasks
         6 tasks recovered after a command failed. 2 included a user correction.
         Current instruction AGENTS.md:32. Historical loading unconfirmed.
         wombat diagnose show D17:I3
```

Use the [seven ETCLOVG responsibilities](../architecture/2026-12-21-etclovg.en.md) to show static and historical coverage separately. Distinguish checked scope from supported attribution. Use the same reference across layers and deduplicate totals.

Organize details by observations, possible causes and verification steps. Users can trace the summary to distinct tasks, failed steps, recovery actions, times and redacted source references. They can inspect comparable tasks without the problem. Identify the versions and scope of the evidence. Read details from the saved evidence only. If a reference expires during draft preparation, keep the original summary. Mark the evidence as unavailable for review. Never substitute a new record.

Support `--help` and `--json` for each command. Help does not scan a project. Do not prompt without a terminal. Write JSON to standard output with request status, summary, structured data and available next actions. Send progress to standard error. Distinguish the static check reference, history scope and coverage, total and returned issue counts, evidence gaps and output truncation. Return a cursor when a list exceeds the limit. Use `wombat diagnose issues DIAGNOSIS_ID --cursor CURSOR` to continue the same diagnosis. Reject cursors from other diagnoses. Paging and detail queries do not repeat the scan.

| Condition | CLI behavior |
|---|---|
| No history requested, no records in scope or no static findings | Distinguish these outcomes. Preserve results from the other source. Omit the rate when there are no comparable tasks. |
| Authorized source unavailable, records incomplete or coverage partial | Identify the limited capability, skipped counts, reasons and recovery steps. Mark partial coverage. Do not declare a clean result. If history access is unavailable, keep static results and identify available manual selection options. |
| Access denied, project mismatch, invalid reference or failed operation | Reject the affected operation. Return a stable reason code and a safe next action. Where appropriate, suggest `wombat diagnose` without history options in an authorized project. Never switch Agents automatically. |
| Cancellation or interruption | Stop outstanding calls. Keep published results and actual usage. Rerunning produces a new report. |

Follow [CLI exit codes](../../../../plugins/interfaces/cli/README.md). A successful result returns `0`, including results with issues or explicit partial coverage. An invalid request or operation failure returns `1`. Cancellation returns `130`. Scripts must check request status, coverage and findings separately. A successful exit does not imply an absence of issues.

### History scope and evidence

Use [privacy controls](../../../reference/privacy.en.md) for read-only local discovery and filtering. Do not invoke models, replay recorded commands or run scripts or Hooks in this step. Count only tasks with verified project identity, boundaries and completion in a history window. Count completed turns with independent task boundaries even if a later turn is active. Exclude active turns, other projects, uncertain ownership and Wombat trials. Report exclusions by source and reason. Use excerpts only for supported facts and exclude incomplete tasks from rates.

Keep only necessary redacted summaries, versions and evidence references in the private data directory outside the project. Default output must exclude raw conversations, credentials, personal paths and full tool output. History cannot authorize actions. Define the scope and verify permissions separately for model input and export.

Analyze the full selected scope on each request using existing execution records. Count repeated references to one execution once. Reading an old report does not start analysis.

### Describe behavior from execution evidence

[Behavioral analysis](../architecture/2026-12-21-diagnosis-analysis.en.md) compares the task goal, acceptance results and execution trace. Describe each observed deviation in one concrete sentence and cite the steps and outcomes that support it. No predefined category or static rule match is required. A successful task can still show an earlier deviation and recovery.

If only the failure outcome is known, report that result and the evidence gaps. Leave possible causes to attribution. Permission to read history covers local evidence collection only. Model analysis of selected evidence requires separate authorization.

### Grouping, attribution and priority

An Issue summarizes findings, behavioral evidence and relevant diagnoses within a run. Retrieve it by diagnosis ID and issue ID. Observations from the same goal and step sequence may appear together. Show different failure mechanisms separately. Regroup using the evidence in each new run and preserve earlier reports.

Select comparable tasks independently of failure, for example by verification goal and execution conditions. Divide the number of distinct affected tasks by the number of comparable distinct tasks with conclusive evidence. Count inconclusive tasks separately. Ten retries in one task affect only one task. A task can have several issues. Count it once in the total. Count each interval of extra time or token usage only once. Mark unavailable measurements when attribution is uncertain.

Trace requirements, discovery, actual loading, execution, outputs and reporting. Identify the most specific step the evidence supports. If several tasks fail with `npm test` and then succeed with `pnpm test`, check the scripts, instructions and Skills available at the time. Current configuration only supplies clues. Without historical load evidence, do not attribute a failure to an instruction. Identify possible changes to host settings, instructions, Skills, scripts or Lessons. Give the smallest test that can distinguish the explanations.

Sort by severity and then affected task count, both descending. Break ties by stable reference and list unknowns separately. Show evidence and next steps. Report only verifiable duration and token usage.

For rechecks, show comparable tasks, versions and evidence gaps. A passing configuration check or a period without observations cannot prove a behavioral issue resolved. Without comparable tasks, report unknown status.

### Prepare verification from an issue

Prefer a representative task that shows failure and recovery. Keep essential steps and available counterexamples. For each repairable static finding, show `wombat improve --from CHECK_ID:FINDING_ID`. Give separate references when an issue has several findings. To assess behavior, users select an issue and preview a [Case draft](2026-12-12-evaluation-cases.en.md).

The [goal-driven requirements](2026-12-22-goal-driven-improvement.en.md) allow the current Agent to draft directly from authorized evidence. When delegating a behavioral issue to Harness², `--from-issue` supplies diagnosis evidence only. It excludes static `--from` and is invalid for Rules. The user chooses the goal and edit scope. For comparison, select an independent case and execution model. See [handoff and operator selection](../architecture/2026-12-21-repair-operators.en.md).

For a verification detour, retain the original task goal, minimal materials, versions, environment and available tools. The improvement criterion requires verification through a working entry point. Preservation criteria require the same tests and accurate failure reporting. Assess independent test results. Do not reveal the recovery command in the task prompt. List missing inputs, historical versions or independent criteria. Identify the changed scope if current materials replace historical ones.

Users separately choose to save a Case, generate a candidate or run a comparison. Diagnosis leaves the project unchanged. It grants no authority to apply, undo or confirm a Lesson. Check whether the baseline reproduces the problem first. If it does not, leave the issue unverified. Compare success rate, verification coverage, retries, duration and tokens under matched conditions. Hold out similar tasks that played no part in proposal or selection.

### Gains and recurrence

After comparisons confirm that quality and verification coverage did not regress, estimate net savings in time and tokens separately for the same period. Multiply the expected number of affected tasks by measured savings per task in matched trials. Subtract all additional costs of diagnosis, proposals and evaluation. State frequency assumptions and missing measurements. Wombat does not collect usage from Native conversations or host subagents. If required costs are missing, report only verified differences. Partial savings cannot establish a net gain for the whole task. After adoption, report recurrence rates and costs for comparable tasks by actual Harness version. Separate estimates from observations.

The first release delivers local Case previews and issue references for improvement. Model analysis is opt-in. Improvement, trials and writes are separate requests. Assess net gains and post-adoption tracking later.

## Alternatives considered

Two top-level commands would preserve existing scripts, but their default behavior overlaps. New users would have to choose between them. A single entry point requires scripts to update commands and result parsing. Update help, examples and next actions together. Only checks and findings created by Diagnosis can be queried. Reject old Rules references and leave their records untouched.

More static checks can expose potential problems but give little evidence about which fixes matter most. Manual selection limits access but requires users to know where to look. Model analysis of every session can reveal context at the cost of greater data exposure and diagnostic overhead. Local filtering followed by selective analysis can miss problems that require semantic interpretation.

## Acceptance criteria

1. Verify root help, subcommands and next actions in text and JSON. Keep `wombat diagnose` as the only diagnosis command in the CLI. Reject the old commands. The default command uses no network, history or model. With the same workspace, Agent and rules, adding authorized history does not change static results. Test unavailable history and an absence of static findings separately.
2. Verify scope with mixed projects, completed and active turns in one session, trials, and incomplete records. Repeat the diagnosis without duplicate counts.
3. Test a deviation absent from the prompt examples. Trace the report to the task goal, observed result and source steps. Remove key evidence and verify that the report identifies gaps without guessing behavior or cause from a failure status.
4. Create a repeatable Case from a task that took extra steps to find a working verification command. Compare success rate, verification coverage, retries, time, and tokens for the baseline and candidate. Keep the finding unverified if the baseline does not reproduce the problem or materials are insufficient.
5. Check gains on held-out tasks and comparable tasks after adoption. Cover savings above and below overhead, a quality regression, and missing usage. Do not claim positive net savings without sufficient evidence.
6. Group multiple failures in one detour into one issue. Keep unrelated faults with the same exit code separate. Ten retries count as one affected task and ten retries. Without comparable tasks, do not mark a problem as resolved.
7. Without a terminal or model credentials, check text, JSON, paging and exit codes. Test no history requested, no samples, partial coverage, unauthorized access, cancellation and queries across projects. Detail and page queries must not read sources again or duplicate counts.
8. Test redaction and permissions with synthetic sensitive text, forged instructions, expired references and changed materials. After draft preview, verify that source records and project files are unchanged. Verify that no Case was saved and no model call or trial started.
9. Use a broken Hook to verify filtering across Agents, reading stored findings, requesting a repair by reference and rechecking. Verify the scope for a full diagnosis and a single issue. Read the original and new records separately. A recheck must not read history or mark a behavior-only issue as resolved.
10. Compare local and model requests over the same evidence. Verify session limits, denied transmission, incomplete outputs and cancellation. Hand an issue to Suggest without a trial. Reject mixed references and require an independent Case for comparison.
11. Authorize five historical tasks. Three have complete records and one has a confirmed omission. First authorize only local reads. Verify no delegation or material transfer. Then authorize delegation and necessary redacted material transfer separately. Have two subagents review the same omission. Report one omission among three assessable tasks and two unknowns. Without loading evidence, do not attribute the omission to an instruction conflict.
12. With Native alone, ask “Why did you skip that test?” and then “What about the last five tasks?” Answer the first from this turn. After authorization, check the denominator and gaps from item 11 for the second. Retrieve the same saved result with a separately installed user CLI. Verify matching evidence without repeating analysis. Without authorization, read no history and send no material.

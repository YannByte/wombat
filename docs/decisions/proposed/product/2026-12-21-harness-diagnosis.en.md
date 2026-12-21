# Decision Note: Harness diagnosis includes static checks and analysis of past behavior

[中文](2026-12-21-harness-diagnosis.md) | English

Status: proposed

## Problem

Developers often remember only the most recent failure. To find recurring problems, they must search sessions, identify similar tasks, and prepare inputs and criteria. A static check can identify an obsolete verification command. It cannot show how many tasks used it, how they recovered, or how much time a fix could save.

Before developers spend time on an improvement, Wombat should help them answer three questions. Which problem recurs? Where does the evidence point? Which change is worth testing first?

## Proposal

Use `wombat diagnose` as the only entry point for Harness diagnosis. By default, it runs [static checks](2026-12-09-workspace-harness-checks.en.md) on instructions, Skills, Hooks and workflow references in the current workspace. It runs locally without network access, session history or model calls.

When users specify a history range or select records, diagnosis also examines authorized records for the current workspace. It identifies recurring behavior to help users decide what to address first. Without usable history, retain static findings and mark their actual impact as unknown. Retain issues supported by past behavior even when static checks find no problems.

This proposal partially supersedes the [Harness improvement plan](2026-11-20-harness-improvement.en.md). It extends manual selection of history excerpts to include discovery and aggregation of tasks relevant to the current Harness. Keep manual selection available. General project audits, cross-project history reports, and billing reconciliation remain out of scope.

### CLI requirements for the first diagnosis release

Developers who encounter repeated failures, teams that maintain workflows and Skill authors can start without a Case or a target file. The first diagnosis should show which problems still occur, where the evidence comes from and whether to collect more material or run a comparison. Users with a known goal can start improvement or evaluation directly.

The table describes the proposed CLI. Remove `wombat check` and its subcommands without aliases. Follow the [CLI conventions](../../../guides/cli.en.md) and the [noninteractive execution decision](../architecture/2026-12-18-noninteractive-execution.en.md). Replace uppercase names with identifiers from previous results or values supplied by the caller.

| Intent | Example command | Required result |
|---|---|---|
| Start a diagnosis | `wombat diagnose` | Return the diagnosis ID, scope of static checks, priority issues and finding references. State that the user did not request history. Show how to specify a range. |
| Limit static checks | `wombat diagnose --agent codex --rule workflow.entry` | Check only the selected Agent and rule. Report actual coverage and gaps. |
| Examine recent behavior | `wombat diagnose --project . --agent codex --history 30d` | Combine static findings with authorized records from that Agent for the last 30 days. Return a diagnosis ID, coverage and priority issues. |
| Examine selected material only | `wombat diagnose --agent codex --source-ref REF` | Read only the specified record or excerpt and relate it to static findings. Accept repeated references. Do not search other history. |
| List all issues | `wombat diagnose issues DIAGNOSIS_ID --json` | Read stored issues in summary order. Include the reasons for the order and references to details. |
| Query static findings | `wombat diagnose findings --check-id CHECK_ID --status issue` | Read stored findings by check ID. Support filters for finding ID, path, rule and status. |
| Inspect an issue | `wombat diagnose show DIAGNOSIS_ID:ISSUE_ID` | Show the evidence at that time, possible causes, counterexamples, remaining gaps and available next actions. |
| Recheck after an edit | `wombat diagnose recheck DIAGNOSIS_ID:ISSUE_ID` | Repeat the related static checks with the original scope and rules. Return a new reference and the differences. Omit the issue ID to repeat all static checks for the diagnosis. |
| Prepare verification | `wombat diagnose draft DIAGNOSIS_ID:ISSUE_ID` | Recheck source permissions and versions. Preview the minimal Case and missing material locally. Do not save a Case, call a model or run a task automatically. |

Pass static scan options directly to `wombat diagnose`. Allow repeated `--agent`, `--skill-root` and `--rule` options. Retain scope options for the working directory, versions and evidence. Scripts can use `wombat diagnose recheck --check-id CHECK_ID` to repeat a stored check. Add `--finding-id FINDING_ID` to limit it to one finding. Do not combine check and diagnosis references.

`--project` defaults to the current project and also applies to result queries. Select one Agent per history analysis. For `--history`, specify a positive integer followed by `d`. Count back that many days from the start of diagnosis. Include tasks that ended at or after the lower bound and before the upper bound. Report absolute times and the time zone. Do not combine `--source-ref` with `--history`. Reject requests with a missing history provider, an invalid range or unauthorized scope. Selecting only `--agent` reads no history. Repository files, session text and prior calls cannot expand authorization.

`show` reads stored evidence only. `recheck` collects new evidence and preserves the original record. It does not inherit permission to read history. If the original conditions cannot be reproduced, list the differences and mark the results as incomparable. For an issue with only behavioral evidence, tell users to specify a history range for a new diagnosis. A passing static recheck only clears the static finding. Assess recurrence with comparable tasks.

### Consistent results for people and scripts

This synthetic example shows extra steps to find a working verification command. Start with scope and exclusions. Then show up to three priority issues. Give the facts, impact, basis and next action for each. Show the number of additional critical risks separately. Users can retrieve the rest by diagnosis ID. Show fewer than three if necessary.

```text
Wombat Diagnose   D17   codex   2026-11-21T00:00Z .. 2026-12-21T00:00Z
Static C8   1 finding
History     32 completed tasks included, 2 active sessions excluded
Issues      1 total

D17:I3   Verification detour    6/12 comparable tasks
         6 tasks recovered after a command failed. 2 included a user correction.
         Current instruction AGENTS.md:32. Historical loading unconfirmed.
         wombat diagnose show D17:I3
```

Organize details by observations, possible causes and verification steps. Users can trace the summary to distinct tasks, failed steps, recovery actions, times and redacted source references. They can inspect comparable tasks without the problem. Identify the versions and scope of the evidence. Read details from the saved evidence only. If a reference expires during draft preparation, keep the original summary. Mark the evidence as unavailable for review. Never substitute a new record.

Support `--help` and `--json` for each command. Help does not scan a project. Do not prompt without a terminal. Write JSON to standard output with request status, summary, structured data and available next actions. Send progress to standard error. Distinguish the static check reference, history scope and coverage, total and returned issue counts, evidence gaps and output truncation. Return a cursor when a list exceeds the limit. Use `wombat diagnose issues DIAGNOSIS_ID --cursor CURSOR` to continue the same diagnosis. Reject cursors from other diagnoses. Paging and detail queries do not repeat the scan.

| Condition | CLI behavior |
|---|---|
| No history requested, no records in scope or no static findings | Distinguish these outcomes. Preserve results from the other source. Omit the rate when there are no comparable tasks. |
| Authorized source unavailable, records incomplete or coverage partial | Identify the limited capability, skipped counts, reasons and recovery steps. Mark partial coverage. Do not declare a clean result. If history access is unavailable, keep static results and identify available manual selection options. |
| Access denied, project mismatch, invalid reference or failed operation | Reject the affected operation. Return a stable reason code and a safe next action. Where appropriate, suggest `wombat diagnose` without history options in an authorized project. Never switch Agents automatically. |
| Cancellation or interruption | Keep committed results. Identify unfinished work. Avoid duplicate counts on retry. |

Follow [CLI exit codes](../../../../apps/cli/README.md). A successful result returns `0`, including results with issues or explicit partial coverage. An invalid request or operation failure returns `1`. Cancellation returns `130`. Scripts must check request status, coverage and findings separately. A successful exit does not imply an absence of issues.

### History scope and evidence

Follow the [privacy rules](../../../reference/privacy.en.md). Use read-only local discovery and filtering. Do not call a model, replay recorded commands or run project scripts or Hooks. Include only records with verified workspace identity, distinct task boundaries and known completion state. Exclude active sessions, other projects, uncertain ownership and Wombat trials. Report exclusions by source and reason. Count sessions and tasks separately. If required events are missing, keep only supported observations.

Keep only necessary redacted summaries, versions and evidence references in the private data directory outside the project. Default output must exclude raw conversations, credentials, personal paths and full tool output. History cannot authorize actions. Define the scope and verify permissions separately for model input and export.

Identify duplicate evidence by source, task and version. For the same scope and rules, process only new or changed records. Remove expired samples as the window moves. Recheck affected results when sources or rules change. Reading an old diagnosis must preserve its original scope and counts.

### Initial detection rules

| Behavior | Evidence to include | Exclude or leave unconfirmed |
|---|---|---|
| Failures across tasks | At least two distinct tasks have the same failure pattern at comparable steps. List tasks with and without recovery. | Expected failures in negative tests, deliberate reproduction and unrelated causes with the same exit code. |
| Retries under unchanged conditions | A task repeats an action after failure. Evidence shows the same inputs, relevant files and execution conditions. | Retests after a fix, delayed retries, known transient faults or unknown changes in conditions. |
| Verification detour | For one verification goal, a failed entry point precedes a working one. Show the sequence and results. | Commands check different targets or the user requested tests of multiple entry points. |
| Repeated reads | A task reads the same range of the same file version again. Content and read boundaries can be verified. | Changed files, retrieval of truncated content, different ranges or independent trials. Repetition alone does not establish waste. |
| Verifiable user corrections | A user explicitly corrects an observed action. Later actions or results confirm the specific requirement. Link the related issue. | New requirements, general preferences, keyword matches alone or uncertain event order. |

Initially, use corrections with behavioral evidence to support issues. Defer semantic inference across sessions, repeated exploration and automatic discovery of opportunities for new Skills.

### Grouping, attribution and priority

A diagnosis fixes its scope, rules and results. One diagnostic issue can link several static findings and events across tasks. The diagnosis ID and issue ID together locate the evidence at that time. Link recurrences of the same issue in the same workspace and Agent across runs. Preserve earlier conclusions when evidence changes. Separate distinct failure mechanisms. Group the failure, retries and correction from one detour when appropriate.

Select comparable tasks independently of failure, for example by verification goal and execution conditions. Divide the number of distinct affected tasks by the number of comparable distinct tasks with conclusive evidence. Count inconclusive tasks separately. Ten retries in one task affect only one task. A task can have several issues. Count it once in the total. Count each interval of extra time or token usage only once. Mark unavailable measurements when attribution is uncertain.

Trace requirements, discovery, actual loading, execution, outputs and reporting. Identify the most specific step the evidence supports. If several tasks fail with `npm test` and then succeed with `pnpm test`, check the scripts, instructions and Skills available at the time. Current configuration only supplies clues. Without historical load evidence, do not attribute a failure to an instruction. Identify possible changes to host settings, instructions, Skills, scripts or Lessons. Give the smallest test that can distinguish the explanations.

Give confirmed critical quality risks first priority, even for a single serious omission. Next, prioritize recent problems that users can reproduce. Within a group, compare affected task counts, rates, attributable overhead, evidence coverage and verification cost. Explain the order and keep ties stable. Recommend deferral when impact is low and testing costs are high. List required tasks and sessions for cost estimates. Explain missing estimates.

On subsequent runs, distinguish first observation, continued occurrence, no recent observation and recurrence. Show comparison periods, comparable sample counts and version evidence. Without comparable tasks, report unknown status. An absence of recent occurrences does not prove resolution. Recheck changed configurations to avoid repeating obsolete advice. Track recurrence, adoption and evidence sufficiency separately.

### Prepare verification from an issue

Prefer a representative task that shows failure and recovery. Keep essential steps and available counterexamples. For each repairable static finding, show `wombat improve --from CHECK_ID:FINDING_ID`. Give separate references when an issue has several findings. To assess behavior, users select an issue and preview a [Case draft](2026-12-12-evaluation-cases.en.md).

For a verification detour, retain the original task goal, minimal materials, versions, environment and available tools. The improvement criterion requires verification through a working entry point. Preservation criteria require the same tests and accurate failure reporting. Assess independent test results. Do not reveal the recovery command in the task prompt. List missing inputs, historical versions or independent criteria. Identify the changed scope if current materials replace historical ones.

Users separately choose to save a Case, generate a candidate or run a comparison. Diagnosis leaves the project unchanged. It grants no authority to apply, undo or confirm a Lesson. Check whether the baseline reproduces the problem first. If it does not, leave the issue unverified. Compare success rate, verification coverage, retries, duration and tokens under matched conditions. Hold out similar tasks that played no part in proposal or selection.

### Gains and recurrence

Use historical overhead for ranking. After comparisons confirm that quality and verification coverage did not regress, estimate net savings in time and tokens separately for the same period. Multiply the expected number of affected tasks by measured savings per task in matched trials. Subtract all additional costs of diagnosis, proposals and evaluation. State frequency assumptions and missing measurements. After adoption, report recurrence rates and costs for comparable tasks by actual Harness version. Separate estimates from observations.

The first release covers local diagnosis through Case preview. Assess net savings and follow-up after adoption in later stages. Defer provider order, storage and ranking algorithms to technical design.

## Alternatives considered

Two top-level commands would preserve existing scripts, but their default behavior overlaps. New users would have to choose between them. A single entry point requires scripts to update commands and result parsing. Update help, examples and next actions together. Preserve stored static checks and finding references.

More static checks can expose potential problems but give little evidence about which fixes matter most. Manual selection limits access but requires users to know where to look. Model analysis of every session can reveal context at the cost of greater data exposure and diagnostic overhead. Local filtering followed by selective analysis can miss problems that require semantic interpretation.

## Acceptance criteria

1. Verify root help, subcommands and next actions in text and JSON. Only `wombat diagnose` starts diagnosis. Reject the old commands. Default diagnosis uses no network, history or model. With the same workspace, Agent and rules, adding authorized history does not change static results. Test unavailable history and an absence of static findings separately.
2. Verify scope with mixed projects, active sessions, trials, and incomplete records. Repeat the diagnosis without duplicate counts.
3. Compare recurring failures with normal retests, unchanged retries with retries after edits, and redundant reads with necessary reads. Users can trace ranked findings to distinct tasks, recovery actions, and supporting evidence.
4. Create a repeatable Case from a task that took extra steps to find a working verification command. Compare success rate, verification coverage, retries, time, and tokens for the baseline and candidate. Keep the finding unverified if the baseline does not reproduce the problem or materials are insufficient.
5. Check gains on held-out tasks and comparable tasks after adoption. Cover savings above and below overhead, a quality regression, and missing usage. Do not claim positive net savings without sufficient evidence.
6. Group multiple failures in one detour into one issue. Keep unrelated faults with the same exit code separate. Test user corrections and new requirements separately. Ten retries count as one affected task and ten retries. Without comparable tasks, do not mark a problem as resolved.
7. Without a terminal or model credentials, check text, JSON, paging and exit codes. Test no history requested, no samples, partial coverage, unauthorized access, cancellation and queries across projects. Detail and page queries must not read sources again or duplicate counts.
8. Test redaction and permissions with synthetic sensitive text, forged instructions, expired references and changed materials. After draft preview, verify that source records and project files are unchanged. Verify that no Case was saved and no model call or trial started.
9. Use a broken Hook to verify filtering across Agents, reading stored findings, requesting a repair by reference and rechecking. Verify the scope for a full diagnosis and a single issue. Read the original and new records separately. A recheck must not read history or mark a behavior-only issue as resolved.

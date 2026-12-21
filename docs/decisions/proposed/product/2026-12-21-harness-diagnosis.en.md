# Decision Note: Harness diagnosis includes static checks and analysis of past behavior

[中文](2026-12-21-harness-diagnosis.md) | English

Status: proposed

## Problem

Developers often remember only the most recent failure. To find recurring problems, they must search sessions, identify similar tasks, and prepare inputs and criteria. A static check can identify an obsolete verification command. It cannot show how many tasks used it, how they recovered, or how much time a fix could save.

Before developers spend time on an improvement, Wombat should help them answer three questions. Which problem recurs? Where does the evidence point? Which change is worth testing first?

## Proposal

Diagnosis (Diagnose) includes [static checks (Check)](2026-12-09-workspace-harness-checks.en.md) and analysis of past behavior. Check identifies issues that rules can establish in the current Harness. Analysis of authorized workspace history identifies recurring behavior. Diagnose connects these sources of evidence to help users decide what to address first.

Users can run Check independently without reading session history or calling a model. If no history is available, Diagnose still reports static findings and marks their actual impact as unknown. If Check finds no issues, Diagnose retains findings supported by historical evidence.

 This proposal partially supersedes the [Harness improvement plan](2026-11-20-harness-improvement.en.md). It extends manual selection of history excerpts to include discovery and aggregation of tasks relevant to the current Harness. Keep manual selection available. General project audits, cross-project history reports, and billing reconciliation remain out of scope.

### Find recurring behavior first

Start with failures across tasks, retries under unchanged conditions, extra steps to find a working verification command, and repeated reads. Rank findings by the number and proportion of comparable tasks affected, observed extra time or tokens, and evidence coverage. Count ten retries in one task as one affected task. Report retries separately. Repetition alone does not establish waste for tests after edits, reads after file changes, or independent comparison trials.

Use read-only local analysis by default. Discovery and initial filtering require no model calls. Exclude active sessions, records with uncertain project ownership, and Wombat trials. Report the time range, available sources, counts, reasons for exclusions, and evidence gaps. Process only new or changed records on subsequent scans. Avoid duplicate counts. Show redacted summaries and traceable source references by default. Sending material to a model requires separate authorization for that use.

### Help users decide where to make a change

Separate observations, possible causes, and verification steps for each finding. For example, several tasks failed with `npm test` and then succeeded with `pnpm test`. Use the Check results to examine the verification options available at the time. Recommend an instruction change for obsolete guidance or a script fix for a broken script. If only today's configuration is available, mark the historical cause as unconfirmed.

Explain where to address the problem and why. Consider host settings, project instructions, Skills, verification scripts, and long-term lessons. Later, cover repeated searches and user corrections. Test problems that history can reproduce before expanding general static checks. A finding grants no permission to change settings or save a long-term lesson.

### Verify gains in comparisons and later tasks

When a user selects a finding, extract minimal inputs, execution conditions, improvement goals, and behavior to preserve from representative tasks. Prepare a [Case draft](2026-12-12-evaluation-cases.en.md). Identify missing inputs or independent criteria that prevent verification. When the evidence is sufficient, use the existing improvement, comparison, regression, and lesson reuse workflows. Reserve similar tasks that did not inform the proposed change to test whether gains persist.

Estimate net savings in time and tokens separately if quality and verification coverage hold. For one period, multiply the expected number of affected tasks by the measured savings per task in matched trials. Subtract all additional costs of diagnosis, proposal generation, and evaluation for that period. Show frequency assumptions and missing measurements. Use historical overhead only for ranking. After adoption, report observed recurrence rates and costs separately for comparable tasks by actual Harness version.

This proposal leaves command names, host integration order, storage, and ranking formulas open.

## Alternatives considered

More static checks can expose potential problems but give little evidence about which fixes matter most. Manual selection limits access but requires users to know where to look. Model analysis of every session can reveal context at the cost of greater data exposure and diagnostic overhead. Local filtering followed by selective analysis can miss problems that require semantic interpretation.

## Acceptance criteria

1. For the same workspace, host, and rules, verify that Check gives identical static results on its own and within Diagnose. Confirm that Check alone reads no session history and makes no model calls. Test both unavailable history and an absence of static findings.
2. Verify scope with mixed projects, active sessions, trials, and incomplete records. Repeat the diagnosis without duplicate counts.
3. Compare recurring failures with normal retests, unchanged retries with retries after edits, and redundant reads with necessary reads. Users can trace ranked findings to distinct tasks, recovery actions, and supporting evidence.
4. Create a repeatable Case from a task that took extra steps to find a working verification command. Compare success rate, verification coverage, retries, time, and tokens for the baseline and candidate. Keep the finding unverified if the baseline does not reproduce the problem or materials are insufficient.
5. Check gains on held-out tasks and comparable tasks after adoption. Cover savings above and below overhead, a quality regression, and missing usage. Do not claim positive net savings without sufficient evidence.

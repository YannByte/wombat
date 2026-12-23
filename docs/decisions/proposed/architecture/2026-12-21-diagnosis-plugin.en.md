# Decision Note: Add the Diagnosis core plugin and separate checks from repairs in Rules

[中文](2026-12-21-diagnosis-plugin.md) | English

Status: proposed

## Problem

A static check can locate a broken Hook reference. If six tasks switch to another verification command after a failure, we need historical evidence to determine whether a common defect affected them. Users must be able to inspect and recheck both kinds of problems without starting an improvement. Repairing a confirmed finding must also work without access to history.

The Rules package currently provides result queries, static checks and an improvement method. Keeping this boundary would tie diagnosis records to one improvement method. Moving the entire package into Diagnosis would bring candidate revisions and improvement workflows into read-only operations.

## Proposal

Add Diagnosis as the fourth core plugin in its own package, `plugins/diagnosis` (`@wombat/diagnosis`). It interprets evidence, saves the results of each run and groups shared defects across tasks. Keep Rules as an independent method for deterministic repairs. Follow the single entry point in the [product decision](../product/2026-11-20-harness-improvement.en.md#diagnosis) and the [diagnosis model](2026-12-21-diagnosis-model.en.md).

### Dependencies and record ownership

Allow two additional core dependencies. Diagnosis can call Workspace. Improvement can request public checks and evidence from Diagnosis as needed. Keep the other dependency directions unchanged. Diagnosis cannot call Improvement or Evaluation. For trial evidence, the entry point passes read-only materials that Evaluation has verified. For static prerequisites, the entry point supplies Evaluation with verified check evidence for the specified version. Plugins cannot read another plugin's storage.

The [analysis design](2026-12-21-diagnosis-analysis.en.md) separates trace modeling from behavioral analysis. Inside the package, `DiagnosisService` coordinates five domain modules for static analysis, trace modeling, behavioral analysis, attribution and flaw consolidation. These modules share the plugin boundary. The application service controls execution and handoffs. Domain policies determine verdicts and ranking.

A `DiagnosisRun` fixes scope, versions, coverage and conclusions. `DIAGNOSIS_ID:ISSUE_ID` locates a group of static findings or diagnoses and any linked Flaw within that run. Observations without attribution remain visible. Queries preserve the original grouping and order. New runs leave old reports unchanged.

Workspace returns records and exclusion counts by reason for both selected sources and time windows. Agents declare support for time windows. Diagnosis stores project identity, the check reference, Agents and source capabilities. Queries retain this scope for subsequent actions. The CLI must not guess the Agent. A saved scope grants no read permission.

### Split Rules

Move queries from `rulesReaderPlugin` and the rules, checks, evidence verification and rechecks from `rulesPlugin` into Diagnosis. A rule can suggest a unique repair within its constraints. Diagnosis verifies the finding, target, facts and rule versions. It supplies the suggestion and recheck evidence. It cannot register revisions or apply changes.

Keep `rulesMethodPlugin` in `@wombat/improver-rules`. Use only the ports that Improvement grants to select a suggestion, request a candidate revision and request a recheck. Return no change when there is no unique repair. Improvement manages attempts and delivery. Workspace controls revisions and writes. Harness² can request the same checks without loading the Rules repair method. A passing configuration recheck establishes only that the corresponding static issue has cleared.

Storage gives Diagnosis its own record namespace. Use only checks and repair evidence created under Diagnosis. Reject references to records owned by the former Rules plugin. Do not read, migrate, overwrite or delete those records. Reject unknown storage versions and preserve the original data.

### Compose each request

- By default, bind only static analysis, the required Workspace facts and storage. Recheck the original check scope with fresh evidence. Do not inherit authorization to read history.
- For selected references, honor the source bounds of TaskSource. Time windows require a separate read-only Workspace history capability. Agent plugins project both using the [source evidence contract](2026-12-21-trace-modeling.en.md). Never scan unselected sources or count one turn as a complete task.
- Queries and pagination read saved results only. A Case draft preview verifies the selected sources again without saving a Case, calling a model or starting a trial.
- Reuse Runtime composition, scopes, cancellation and deadlines. Check session budgets separately for independent model runs. Analyze each new diagnosis within its requested scope. Persist only the input references, digests and state needed to verify pending tasks and answers. No separate queue, incremental index or general scheduler is required.

When the caller explicitly selects a model under the [product decision](../product/2026-11-20-harness-improvement.en.md#diagnosis), bind the existing read-only Agent capability to `Diagnoser`. Diagnosis limits the input and the caller checks permission and budget. The role cannot expand access, execute historical commands or write to the project. One investigation can inspect evidence over several turns and return observations and attribution. Consolidation reuses that capability without a new plugin or Agent process type.

### Host participation in analysis

Diagnosis exposes static checks, authorized evidence retrieval, issue and evidence queries, verification drafts and rechecks through named operations. For judgments, use the [analysis method](2026-12-21-diagnosis-analysis.en.md) to prepare inputs, instructions and response checks for screening (`triage`), trace links (`trace`), attribution (`diagnoser`) and grouping across tasks (`consolidator`). Dispatch only necessary roles. Independent calls and [host handoffs](2026-12-22-host-native.en.md) share this logic. Reading a task starts no model.

Under the [diagnosis Agent decision](2026-12-23-diagnosis-agents.en.md), the main session explains facts. Only authorized host subagents with fresh context supply formal diagnosis responses. Diagnosis checks step links, causes and counterevidence. It decides grouping and computes denominators, retries, recoveries and coverage gaps from eligible records. Host opinions cannot add historical samples, prove past loading or replace missing evidence. Without a usable response, retain deterministic findings and mark unanalyzed scope.

### Scope of supersession

This proposal extends the count and dependencies of [core plugins](2026-12-13-core-plugins.en.md). It supersedes Rules ownership of checks and records in [plugin responsibilities](2026-12-13-plugin-responsibilities.en.md), [rule-based improvement](2026-12-14-rule-based-improvement.en.md), [workspace storage](2026-12-13-workspace-storage.en.md) and [Agent static checks](2026-12-19-agent-static-checks.en.md). Keep native fact extraction, rule criteria, repair safeguards and storage isolation. Retain the [plugin package](2026-12-19-plugin-packages.en.md) split criteria.

## Alternatives considered

Keeping a separate Rules check plugin would reduce migration work but spread static verdicts, evidence queries and rechecks across two record owners. Moving all of Rules into Diagnosis would remove a package but introduce a dependency on the Improver contract. Splitting the responsibilities changes the assembly and requires a new check before repair. It lets diagnosis and repair operate and evolve independently.

## Acceptance criteria

1. Remove the Rules repair method, Improvement and Evaluation. Static checks, history analysis, queries and rechecks still work. Removing the history provider leaves default diagnosis unchanged. Read-only result queries load no Agent.
2. Verify run and issue references for static, behavioral and combined evidence. Regroup in a new run and read an old page again. Its order, evidence and counts stay fixed. Retrying after cancellation counts each task once.
3. Reject old Rules references for queries, rechecks and repairs. Verify that a new diagnosis creates independent records and leaves old data unchanged. Reject stale or out-of-scope repairs after changes to facts, rule versions or workspace. Reject unknown storage versions without data loss.
4. Request the same check through Rules and Harness². Verify matching verdicts and a static repair without history or model access. Produce no candidate when no unique repair exists. A passing static check cannot close a behavioral issue.
5. Reject reverse dependencies and direct access to another plugin's storage in boundary checks. Test default requests, selected sources, scope violations and missing capabilities. Verify that default diagnosis, result queries and draft previews start no models or trials and apply no changes.
6. Submit identical answers through the host and independent calls for the same frozen traces. Check matching issues, denominators, retries and counterevidence. For fabricated step references or missing attribution retain observations and gaps without an extra model call.

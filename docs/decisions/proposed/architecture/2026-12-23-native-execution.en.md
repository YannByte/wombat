# Decision Note: Choose the executor for each Native task

[中文](2026-12-23-native-execution.md) | English

Status: proposed

## Problem

After a user flags a missed test, the current Agent can draft a change. Looking for counterevidence needs another perspective. To verify that a new session loads the revised instructions and completes the task, we must also control the working copy, tools and loading conditions. A fresh context solves only part of this problem. Requiring a separate sandbox for each subagent prevents hosts without that feature from requesting isolated verification.

## Proposal

Under [goal-driven improvement](../product/2026-11-20-harness-improvement.en.md#execution-and-adoption), users stay in the original conversation. Business plugins choose an executor for each step based on evidence requirements, capabilities and authorization. This decision supersedes the requirement in [Native trials](2026-12-23-native-trials.en.md) to use only host subagents for formal trials and independent semantic reviews. Retain frozen inputs, isolated trials, independent evidence and adoption criteria.

### Who performs each step

| Executor | When to use it | Responsibilities and limits |
|---|---|---|
| Current Agent | Explain observations, draft changes and design cases from visible context. Request permission, report progress and explain recommendations. | Reuse the exact revision of an existing candidate. An Agent that knows the correction or answer cannot establish an independent pass. The user decides whether to adopt. |
| Host subagent | Investigate in parallel, seek counterevidence, suggest alternatives and review candidates. Conduct formal inquiries under the [diagnosis Agent decision](2026-12-23-diagnosis-agents.en.md). | The host manages delegation, permissions, usage and cancellation. Assistants may inherit context. Independent review requires a separate fresh context, read-only access to approved materials and verified independence. Check anonymity separately for blind review. |
| Agent CLI | Start controlled independent sessions through the target Agent’s command-line program. Check instruction loading, Skill activation, comparisons that write files and repeated regression tests. A review that needs isolation unavailable in the host can also receive separate authorization. | The Agent plugin manages sessions and termination. Environment restricts files, tools and network access for the task. Each writable trial has its own copy. Skill probes use read-only sessions. Executors cannot grade their own work. |

Run static checks, record matching, file checks and deterministic scoring locally without a model. Reuse comparable evidence first. Host collaboration has no general requirement for a separate directory or sandbox. If independence or isolation requirements cannot be met, stop that step. Explain the gap and options. Never switch executors automatically, relax criteria or count assistance as independent verification.

### Isolated verification in the original conversation

1. The current Agent requests a preview through the [Native interface](2026-12-22-native-cli.en.md). Evaluation applies the same feasibility checks as execution. List the target Agent and model, both revisions, tasks, rounds, remaining trial and review counts, outgoing material and expected or unknown usage. A preview starts no model or trial.
2. Check permission separately for history access, host delegation, Agent CLI execution and material transfer. A conversation-only request permits the current Agent and approved local tools. Advice alone excludes trials. Permission for a subagent alone excludes the Agent CLI. Proceed within existing authorization. Obtain permission before expanding scope.
3. `wombat-native` calls shared business operations. Evaluation uses the Agent plugin and the [trial lifecycle](2026-12-19-evaluation-trial-lifecycle.en.md) without starting the user CLI `wombat` or parsing its output. Users need not switch workspaces, copy commands or pass internal IDs. Tool availability in the host does not establish availability in isolation.
4. Evaluation links run and trial references and checks the actual executor, context, loading, command results and deliverable changes. Supplying instructions manually cannot prove automatic loading. Preserve observations and mark unsupported conclusions unconfirmed. The current Agent explains the shared assessment. Apply and undo require separate permission.

The host manages resources for the current Agent and subagents. Wombat sets no Native budget or quota shared across interfaces. A separately authorized Agent CLI run keeps its own budget, accounting and recovery rules. On cancellation, stop dispatch. The host cancels subagents. The Agent plugin stops independent sessions by run reference. An interrupted conversation cannot prove process termination. Follow the trial decision for termination checks, evidence collection and deduplication.

## Alternatives considered

- Delegating everything to host subagents simplifies scheduling in the conversation. Fresh contexts alone cannot ensure separate copies or correct project instruction loading.
- Starting an Agent CLI for every step helps reproducibility but loses current context and adds calls. Choosing by task requires separate checks on authorization, cancellation and evidence sources.

## Acceptance criteria

1. Ask Codex for an explanation or a direct draft. Verify no delegation or trial. Authorize only a subagent to seek counterevidence. Check that no independent Agent process starts. Expose answers or version labels and reject the corresponding independent or blind conclusion.
2. Install only Native and the target Agent CLI. Disable separate sandbox settings for host subagents. Decline verification after preview and check for zero trials. Then authorize an isolated comparison and complete [trial acceptance](2026-12-23-native-trials.en.md) in the original conversation without invoking the user CLI. Remove the target Agent CLI or isolation capability. Retain the draft and explain how to resume.
3. Cancel a host inquiry and an Agent CLI trial separately. Check actual termination, budget ownership, evidence and copy release. Retrieve the record after interruption. Queries never rerun work. Resume only missing steps. Both interfaces and reports reach the same conclusion from the same evidence.

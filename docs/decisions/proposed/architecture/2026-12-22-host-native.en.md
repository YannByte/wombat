# Decision Note: CLI and Host Native share business plugins

[中文](2026-12-22-host-native.md) | English

Status: proposed

## Problem

A user asks why the Agent skipped tests. The current Agent can see the correction and command results. Starting a separate session can lose evidence and adds cost. To check whether a fresh session would also skip tests, repeating the task with the answer in context would bias the comparison. Terminals and CI also need to work without a current conversation.

## Proposal

### Choose the interaction mode and the executor separately

CLI and Host Native are equal ways to use Wombat. In CLI mode a terminal user, script or CI selects operations. In Host Native mode the current Agent organizes work with visible context, native tools and user authorization. It shows delegation, progress and interruptions. Both modes follow the [goal-driven product decision](../product/2026-11-20-harness-improvement.en.md#execution-and-adoption).

This proposal supersedes the requirement to route all interactions and business calls through the CLI in [CLI-only delivery](2026-12-17-cli-only.en.md), the [operation contract](2026-12-13-host-operations.en.md), [official Skill delivery](2026-12-22-agent-skill-delivery.en.md) and the [conversation decision](../product/2026-11-20-harness-improvement.en.md#entry-points). Keep the [CLI plugin](../../implemented/architecture/2026-12-22-cli-plugin.en.md) responsibilities, independent installation, named operations and [guides on demand](2026-12-22-skill-references.en.md). Under the [host distribution decision](2026-12-22-native-distribution.en.md), Native can use host plugins. The user CLI does not manage marketplaces.

1. The official Skill guides activation, routing and conversation. Business plugins provide professional guidance. Agent plugins maintain host differences. Assemble applicable content at build time and test each host and version.
2. The host can explain or draft directly. Under the [separate CLI decision](2026-12-22-native-cli.en.md), use the independent `wombat-native` executable for business operations. The Skill and this program form the Native interface. A call grants no permission to start another model.

Under [executor selection](2026-12-23-native-execution.en.md), business plugins choose the current Agent, a host subagent or a separately authorized Agent CLI for each step. Users can request [isolated trials](2026-12-23-native-trials.en.md) in the original conversation. Preserve progress and explain gaps without automatic reassignment.

### Plugin responsibilities

| Owner | CLI mode | Host Native mode | Shared boundary |
|---|---|---|---|
| Interface | CLI parses arguments and owns help, copy, streams and exit codes | With Skill guidance, the current Agent uses context and native tools, retrieves structured results through `wombat-native` and reports progress and conclusions in conversation | Use named commands for business operations. Interfaces never read business storage or decide verdicts |
| Application host and Runtime | The application host selects CLI and required implementations | Bind capabilities only when invoking Wombat operations | Runtime binds contracts, limits effects, propagates cancellation and CLI run budgets and disposes scopes |
| Workspace | Resolve assets and task sources for the selected project | Check host-selected material and register direct drafts or lessons | Verify origins, paths, dependencies and revisions. Control apply, receipts and undo |
| Diagnosis | Run static checks. Read history or call an analysis model with permission | Accept formal reviews from [fresh diagnosis subagents](2026-12-23-diagnosis-agents.en.md) | Verify evidence, separate facts from inference and own grouping, coverage and rechecks |
| Improvement and Improver | The engine organizes authorized exploration | Hand proposals, composition or reflection to the current Agent as needed | Improver sets method policy. Improvement checks scope, CLI budgets, attempts and selection. Direct drafts need no exploration |
| Evaluation, Evaluator and Scorer | Organize independent comparisons, regression runs and reviews | The current Agent suggests cases. Evaluation coordinates isolated trials and read-only reviews and checks evidence from each source | Evaluator defines sampling and comparison methods. Scorer grades against rules. Evaluation freezes conditions and checks isolation, comparability and conclusions |
| Agent and Environment | Adapt native sessions and isolated environments | Agent adapts host delegation, Agent CLI sessions and evidence collection. Environment provides a separate copy per trial | Agent handles product differences. Environment restricts tools, files and networks. The trial runner controls write scope |
| Storage and Maintenance | Store records on demand or explicitly maintain installations | Reuse project records. Loading a Skill never triggers updates | Storage isolates owner records and locks. Maintenance handles only Wombat-managed components |

### Handoffs, evidence and resources

A CLI caller can answer a handoff if supported. Business plugins decide what each role can see. When switching interfaces, retain revision and evidence references and recheck permissions. Reading a record does not transfer scheduling authority.

Reuse the Improvement handoff pattern. Diagnosis, Improvement and Evaluation each decide when to hand off work, which materials to expose and whether to accept results. Each plugin provides the following information through its named operations. The table defines minimum semantics. Each owner defines the fields in its TypeScript contracts.

| Step | Provider and constraints |
|---|---|
| Retrieve a role task | The owner binds the handoff ID to the project, business record, role and frozen input. Specify the goal, stop conditions, separate references and digests for instructions and input, authorized evidence and response schema. Reading a pending task again never restarts the run. |
| Execute and submit | The current Agent completes or delegates work as permitted for the role. Independent host reviews use fresh subagents. Business plugins check authorization for isolated execution separately. Return the handoff ID, input digest, actual executor, inherited context, role result, evidence references and gaps. Mark unverifiable conditions as unknown. |
| Validate and continue | The owner rechecks authorization, pending state, role, revisions, material scope and result. Commit accepted work once. Return the stored result for an identical resubmission. Never overwrite an accepted answer. Preserve records on stale, conflicting or out-of-scope submissions. Continue only within the original authorization. |

[Storage](2026-12-13-workspace-storage.en.md) supplies owner-specific ports. Plugins reuse fingerprint and reference checks. Diagnosis and review can run without Improvement. Waiting for an answer holds no independent session or long-lived write lock.

For example, the current Agent explains a missed test and a subagent checks for conflicting instructions. Without history authorization, report only the current observation. To count occurrences across five previous tasks, Diagnosis obtains authorized records through Workspace, excludes incomplete material and states the denominator. Host opinions cannot add completed tasks or prove past loading. Compare an existing candidate at its exact revision and retain the first result.

Independent review requires checks on visible material and any blinding requirements. For formal trials Evaluation also verifies frozen inputs, revisions, models, environments, execution evidence and criteria. A subagent that inherits corrections or answers can only assist analysis. Mark missing isolation or load evidence as unknown. Host claims alone cannot establish independent verification.

Check authorization separately for history, delegation, transmission to extra models, apply and undo. The host manages the conversation, subagents and cancellation in Native mode. The Skill respects explicit user limits. Wombat creates no Native budget, collects no host usage and reserves no subagent slots. The modes share no quota or assignment record.

When the user separately authorizes an Agent CLI experiment from either interface, its own run budget applies. Child allocations stay within the parent run. Pause and resume preserve usage and reservations for that run. Cancelling a host task cannot establish that the experiment stopped. Check or cancel it by run reference.

## Alternatives considered

- Separate sessions for all reasoning support unattended runs but require reconstructing facts already available in the conversation.
- Letting the host do everything simplifies interaction but makes isolated trials hard to reproduce and removes independent terminal use.
- Scheduling all host subagents centrally would duplicate permission and lifecycle management. Host delegation leaves some usage and isolation conditions unverifiable.

## Acceptance criteria

1. Remove the Skill, Native interface and current conversation. Use a synthetic project in the CLI for static diagnosis, authorized independent improvement, comparison and reporting. Static checks start no model.
2. Ask the host only why it missed tests in this turn. Verify a direct explanation without a history scan, additional session or mandatory command. After authorized delegation, trace the opinion without changing the historical denominator. Remove delegation and verify that no independent model starts automatically.
3. Register a candidate in the host, verify the same revision in CLI and return to the host for review. Verify no second proposal. Both modes reject cross-project references, stale revisions and unauthorized writes. Verify apply and undo separately.
4. Supply a subagent that inherited the answer, a session that claims a load and an independently verifiable trial. The first two cannot prove an independent pass. If a blind review loses anonymity, retain the opinion and disclose the limitation.
5. Delegate and cancel an authorized Native subagent without setting a budget. Verify that Wombat creates no budget record and requires no usage report. Authorize a separate Agent CLI experiment. Inspect it in Native and resume it in the CLI. Verify that its budget persists and excludes host work.
6. Check each host’s collaboration guidance. Remove Native and verify the user CLI still works. Remove the user CLI and verify Native can still retrieve evidence. Without `wombat-native`, explain from visible context and flag unverifiable results.
7. Interrupt attribution, proposal and review handoffs separately. Retrieve the same task and verify unchanged input and instruction digests. Reject a changed project, wrong role, altered material or a reply outside reduced permissions. Repeated submissions and queries cause no extra trials.

# Decision Note: Agent integration and shared operations

[中文](2026-12-13-host-operations.md) | English

Status: proposed

## Problem

A user who asks “Monthly reports keep missing refunds. Can you fix that?” wants to see what changed. Looking up run IDs, writing requests, or switching conversations interrupts the task. If each Agent relies on its own prompts to manage trials, selection, and approval, the same task can get different treatment.

## Proposal

The current Agent interprets the request and calls the CLI through the single main Wombat Skill. Users and scripts can also call the CLI directly. This decision supersedes the [standalone Agent proposal](../../rejected/architecture/2026-12-12-wombat-agent-runtime.en.md). Defer a separate chat process, a second model call to interpret intent, and a Wombat session tree.

### Where users start

| Request in the Agent | Direct CLI command | First result |
|---|---|---|
| Check this project | `wombat check` | Findings, locations, and evidence in scope. Inspection calls no model. |
| Include refunds in the monthly report | `wombat improve "Include refunds in the monthly report"` | Behaviors to improve and preserve, selected tasks, edit scope, and budget |
| Check for omissions in the monthly report | `wombat eval monthly` | Matching Case or Suite, comparison conditions, and gaps. Evaluation can run independently. |

“Turn that procedure into a Skill” and “Remember this lesson” are improvement requests. Users can review a draft without starting an exploration. Saving a Lesson and writing a Skill each require confirmation.

With no arguments, `wombat` shows brief usage and three examples. Use `status` for progress, `resume` to continue, `view` for a report, `apply` to apply a change, and `undo` to reverse it. Keep maintenance and protocol discovery under `wombat system`. These are proposed commands.

Default to the current directory. Match cases to the task or selected materials. Users can override rounds and repetitions. Ask only for required information, disambiguation or approval. Resume, apply and undo require a unique run, reviewed revision or receipt in this project. Never infer the target from recency.

### Choose the executor and then the improver

Two read-only queries are proposed. `wombat agents` lists registered Agents, availability, capabilities and gaps. `wombat models --agent codex` queries the selected product for available models, reasoning efforts and Fast support. The CLI and main Skill use the same public operations. Neither query starts a trial. Static inspection requires no model selection.

For example, a user asks “Run with Codex using GPT-6.1 Terra at medium effort. Improve with GPT-6.3 Astra at high effort. Enable Fast for both.” Verify both choices and preview the [role selections](2026-12-13-plugin-responsibilities.en.md). Model names are illustrative. Users can also request improvement in the current conversation. Standalone evaluation asks only for the choices it needs. If an option cannot be verified, identify the affected role, show available choices and wait for an explicit selection.

### One declaration across interfaces

The owning plugin declares each public Operation once. [Runtime](2026-12-13-cordis-host-plugins.en.md) binds handlers from registrations, checks dependencies, and reports availability. Only explicitly published operations are callable. Internal services stay private on registration. Generate types, JSON Schema, and validators from the TypeScript contracts.

```text
Operation   { name, description, input, output, effects: Effect[] }
Effect      read | model | execute | asset | write | export
Result<T>   { status, summary, data?: T, next? }
status      completed | in_progress | waiting | failed
```

The stable `name` identifies an operation such as `inspection.inspect`, `evaluation.run`, or `change.apply`. A separate operation ID identifies an invocation. The `description` explains its purpose. The `input` and `output` schemas constrain arguments and result data. Short CLI commands and the main Skill use the same defaults, validation, and dispatch. The Skill can discover contracts with `wombat system api` and invoke them with `wombat system call --json`. Users need no JSON.

The `effects` list can combine reads, model calls, task execution, durable asset changes, real workspace writes, and exports. Reject missing, empty, or unknown effects at registration. Block undeclared effects at execution. Effects inform the preview. Apply the [core plugin approval rules](2026-12-13-core-plugins.en.md) to actual arguments, materials, and scope at each dispatch. Callers cannot override declarations or grant themselves permission.

### From preview to results

1. **Preview the plan.** Run read-only steps immediately within authorized scope. Show materials, model services, tools, permissions, isolation, and budget before execution. A trusted entry records a verifiable user decision. If the Agent cannot verify confirmation, show how to review the same operation in a terminal. Model text, operation IDs, and continuation tokens cannot grant approval.
2. **Follow the plan.** The Skill shows progress and supplies requested input. With approval, the current session can submit proposals, combinations, or reflections under the [role contracts](2026-12-12-harness-rsi-orchestration-and-reflection.en.md). Improvement controls rounds and selection. Evaluation runs and assesses tasks independently. The main conversation cannot supply trial results, grade work, or select the winner.
3. **Lead with the result.** For example, “Omissions fell from two to zero. One behavior still needs verification. Wait before applying.” Show coverage, regressions, evidence gaps, the diff, and the [review report](2026-12-12-local-review-report.en.md). Approve apply and undo separately. Distinguish a file change, loading in a fresh session, and better task performance.

### Continuing after a request

A `Result` describes one request. The `summary` addresses the user. The `data` field carries results or references to runs and evidence. The `next` field explains what to do and which input is required. The CLI shows the summary by default. With `--json`, write only structured results to standard output and progress to standard error. Return a waiting status without prompting if a decision is missing.

| Request status | Caller behavior |
|---|---|
| `completed` | Show the result. A query can finish while a run continues. An evaluation can finish with failed tasks. |
| `in_progress` | Check progress while work runs. After a yield at the `stepBudgetMs` boundary, continue automatically with the `continueToken` in `next`. |
| `waiting` | Wait for a choice, approval, proposal, review, or explicit resume. Do not perform a declined operation. |
| `failed` | Explain the cause and remedy. Stop automatic calls on conflicts, input drift, inadequate isolation, or lack of progress. |

Business plugins persist RunState and checkpoints. Bind the token to the workspace, run, frozen conditions, checkpoint version, and assembly fingerprint. After a process change or conversation compaction, read committed state and check authorization and remaining budget again. Replaying a continuation returns existing progress without dispatching twice. User cancellation requires explicit resume. Automatic continuation applies only to a time slice yield. It cannot expand authorization, reset a budget, or restart a terminal run.

## Alternatives considered

A standalone chat could handle natural language outside the Agent but would require separate context and recovery. Putting the loop in the Skill would duplicate scheduling across Agents. With shared operations, terminal users select a command. The design draws on context selection in GitHub CLI, preview before execution in Terraform, and MCP tool descriptions. See the [references](../../REFERENCES.md). No separate MCP server is required.

## Acceptance criteria

1. Start the same monthly report task from an Agent and the CLI. Verify identical scope, budget, approval conditions, and evidence. Inspection uses no model. Evaluation works without a proposer. Starting with no arguments opens no chat.
2. Register a new operation once. Reject duplicate names, missing effects, unknown operations, unauthorized arguments, and forged approvals. Offer a choice for multiple candidates or receipts. Scripts receive a structured waiting result without unintended writes.
3. Switch interfaces during approval and after a time slice yield. Test repeated continuation, cancellation, changed conditions, and exhausted budgets. Never double-count usage, dispatch or write twice, or restore permissions from conversation summaries.
4. Test improvement, no gain, regression, and insufficient evidence. Keep review results after a declined change. Edit a target after approval and verify that both apply and undo protect later edits.
5. Verify that the CLI and main Skill show the same options and role settings for identical inputs. Cover different models on one product, different products, the current conversation and static inspection alone. A missing capability must never cause an automatic Agent or model switch.

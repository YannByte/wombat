# Decision note: Task-oriented CLI and Agent operations

[中文](2026-12-13-host-operations.md) | English

Status: proposed

## Problem

A user who asks “Monthly reports keep missing refunds. Can you fix that?” wants to see what changed. Looking up run IDs, writing requests, or switching conversations interrupts the task. If each Agent relies on its own prompts to manage trials, selection, and approval, the same task can get different treatment.

## Proposal

Under [CLI-only delivery](2026-12-17-cli-only.en.md), users, scripts and Agents call the CLI directly. The current Agent interprets natural language when the user delegates a task. This decision supersedes the [standalone Agent proposal](../../rejected/architecture/2026-12-12-wombat-agent-runtime.en.md). Defer a separate chat process, a second model call to interpret intent, and a Wombat session tree.

### CLI draft for user tasks

The commands below are proposals. See the [CLI guide](../../../guides/cli.en.md) for current usage. CLI commands describe user tasks. Plugins supply capabilities. Adding an improvement method requires no new top-level command.

| Request in the Agent | Direct CLI command | First result |
|---|---|---|
| Check this project | `wombat check` | Issues, locations, coverage gaps and finding references. Read-only checks start no model or exploration |
| Suggest a fix for this finding | `wombat improve --from <finding>` | Rules checks the finding against the current version and returns a minimal diff and recheck result, or explains why the fix is uncertain |
| Include refunds in the monthly report | `wombat improve "Include refunds in the monthly report"` | Behaviors to improve and preserve, selected tasks, edit scope, and budget |
| Check for omissions in the monthly report | `wombat eval monthly` | Matching Case or Suite, comparison conditions, and gaps. Evaluation can run independently. |

`check` calls [Rules](2026-12-14-rule-based-improvement.en.md). `view <ref>` reads the original record. `check --recheck <ref>` collects fresh evidence for a result or finding and returns a new reference. A summary includes the next applicable command with its reference. Use `--agent` to select the target Agent. Checks reject model and execution options.

Improvement manages every `improve` request. A finding alone defaults to Rules. A task goal defaults to Harness². With both, the finding supplies evidence for the goal. Use `--method` to select an available method explicitly. Show the method, materials, permissions and budget before dispatch. Report unavailable methods, insufficient inputs and inapplicable options. Never switch methods, add trials or write changes implicitly. `eval` runs independently without starting an improvement.

Bare `wombat` shows brief help and three common examples. Default to the current directory and match cases by task or materials. Use `status` for progress, `resume` for a paused run, `view` for evidence, diffs and reports, `apply` for a reviewed revision and `undo` for its receipt. Resolve references uniquely within the workspace. Never infer a target from recency. Keep maintenance and protocol discovery under `wombat system`.

Requests to turn a procedure into a Skill or remember a lesson belong to improvement. Users can review a draft without starting an exploration. Confirm saving a lesson and writing a Skill separately.

### Configure only the roles the task needs

Two read-only queries are proposed. `wombat agents` lists registered Agents, availability, capabilities and gaps. `wombat models --agent codex` queries the selected product for available models, reasoning efforts and Fast support. Interactive and scripted calls use the same public operations. Neither query starts a trial. Static checks require no model selection.

For example, a user asks “Run with Codex using GPT-6.1 Terra at medium effort. Improve with GPT-6.3 Astra at high effort. Enable Fast for both.” Verify both choices and preview the [role selections](2026-12-13-plugin-responsibilities.en.md). Model names are illustrative. Users can also request improvement in the current conversation. Standalone evaluation asks only for the choices it needs. If an option cannot be verified, identify the affected role, show available choices and wait for an explicit selection.

The draft uses `--executor-agent` and `--executor-model` for execution, and `--improver-agent` and `--improver-model` for improvement. Use `--executor-effort` and `--executor-fast` for execution, `--improver-effort` and `--improver-fast` for improvement. `--improver-agent current` requires an authorized conversation that can receive role requests. Reject model overrides for that conversation. Show advanced options such as rounds and repetitions only where the selected method or evaluation supports them.

### One declaration for all callers

The owning plugin declares each public Operation once. [Runtime](2026-12-13-cordis-host-plugins.en.md) binds handlers from registrations, checks dependencies, and reports availability. Only explicitly published operations are callable. Internal services stay private on registration. Generate types, JSON Schema, and validators from the TypeScript contracts.

```text
Operation   { name, description, input, output, effects: Effect[] }
Effect      read | model | execute | asset | write | export
Result<T>   { status, summary, data?: T, next? }
status      completed | in_progress | waiting | failed
```

The stable `name` identifies an operation such as `rules.check`, `evaluation.run`, or `change.apply`. A separate operation ID identifies an invocation. The `description` explains its purpose. The `input` and `output` schemas constrain arguments and result data. Task commands and structured requests use the same defaults, validation and dispatch. Callers can discover contracts with `wombat system api` and invoke them with `wombat system call --json`. Users need no JSON.

The `effects` list can combine reads, model calls, task execution, durable asset changes, real workspace writes, and exports. Reject missing, empty, or unknown effects at registration. Block undeclared effects at execution. Effects inform the preview. Apply the [core plugin approval rules](2026-12-13-core-plugins.en.md) to actual arguments, materials, and scope at each dispatch. Callers cannot override declarations or grant themselves permission.

### From preview to results

1. **Preview the plan.** Run read-only steps immediately within authorized scope. Show materials, model services, tools, permissions, isolation, and budget before execution. When approval is needed, the CLI shows the command to review the same operation in a trusted terminal. The terminal records the user’s decision. The caller can proceed only within the approved scope. Model text, operation IDs, and continuation tokens cannot grant approval.
2. **Follow the plan.** The CLI reports progress and requests missing input from the caller. With approval, the current session can submit proposals, combinations, or reflections under the [role contracts](2026-12-12-harness-rsi-orchestration-and-reflection.en.md). The selected method organizes attempts. Improvement verifies budget and selection eligibility. Evaluation runs and assesses tasks independently. The main conversation cannot supply trial results, grade work, or select the winner.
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

1. Run the same monthly report task through the CLI directly and through an Agent. Verify identical scope, budget, approval conditions, and evidence. Checks use no model. Evaluation works without a proposer. Starting with no arguments opens no chat.
2. Register a new operation once. Reject duplicate names, missing effects, unknown operations, unauthorized arguments, and forged approvals. Offer a choice for multiple candidates or receipts. Scripts receive a structured waiting result without unintended writes.
3. Switch callers during approval and after a time slice yield. Test repeated continuation, cancellation, changed conditions, and exhausted budgets. Never double-count usage, dispatch or write twice, or restore permissions from conversation summaries.
4. Test improvement, no gain, regression, and insufficient evidence. Keep review results after a declined change. Edit a target after approval and verify that both apply and undo protect later edits.
5. Verify that terminal output and JSON expose the same options and role settings for identical inputs. Cover different models on one product, different products, the current conversation and static checks alone. A missing capability must never cause an automatic Agent or model switch.
6. Check a broken Hook, view the record, request a rule-based repair and recheck. Viewing never rescans, repairs leave the target untouched and rechecks return new references. Submit the same finding with a task goal and verify method selection and authorization. Removing the chosen method preserves historical reads and never triggers a fallback.

# Decision note: Task-oriented CLI and Agent operations

[中文](2026-12-13-host-operations.md) | English

Status: proposed

## Problem

A user who asks “Monthly reports keep missing refunds. Can you fix that?” wants to see what changed. Looking up run IDs, writing requests, or switching conversations interrupts the task. If each Agent relies on its own prompts to manage trials, selection, and approval, the same task can get different treatment.

## Proposal

The [single CLI decision](../product/2026-12-24-single-cli.en.md) unifies access to operations. Business operations, permissions and recovery rules remain. Conflicting proposals and acceptance criteria below no longer apply.

Under [CLI-only delivery](2026-12-17-cli-only.en.md), users, scripts and Agents call the CLI directly. The current Agent interprets natural language when the user delegates a task. This decision supersedes the [standalone Agent proposal](../../rejected/architecture/2026-12-12-wombat-agent-runtime.en.md). Defer a separate chat process, a second model call to interpret intent, and a Wombat session tree.

[Host collaboration](2026-12-22-host-native.en.md) allows direct explanation and drafting. For business operations call `wombat` with the same effect checks, authorization and recovery as the terminal.

### Select commands by task

Expose named task commands in the user CLI. JSON remains available for results and named inputs. An Agent must be able to complete common workflows with only command help and previous results. The following requirements describe the target behavior. See the [CLI guide](../../../guides/cli.en.md) for released commands. Plugins supply capabilities. Adding an improvement method requires no new top-level command.

| Request in the Agent | Direct CLI command | First result |
|---|---|---|
| Check this project | `wombat diagnose` | Issues, locations, coverage gaps and finding references. Read-only checks start no model or exploration |
| Suggest a fix for this finding | `wombat improve --from <finding>` | Diagnosis verifies the finding against the current version. Rules selects a unique repair. Return a minimal diff and recheck result or explain the uncertainty |
| Include refunds in the monthly report | `wombat improve "Include refunds in the monthly report"` | Behaviors to improve and preserve, selected tasks, edit scope, and budget |
| Check for omissions in the monthly report | `wombat eval monthly` | Evaluation plan for the current version, matching cases and gaps |
| Did the Agent skip tests after we shortened the instructions? | `wombat compare --file validation.yaml` | Original and candidate versions, common task conditions, criteria and budget |

Under the [Harness diagnosis proposal](../product/2026-11-20-harness-improvement.en.md#diagnosis), `diagnose` calls [Diagnosis](2026-12-21-diagnosis-plugin.en.md) for static checks by default. `diagnose show` reads stored evidence for an issue. `diagnose recheck` collects fresh static evidence and returns a new reference. A summary includes the next applicable command with its reference. Use `--agent` to select the target Agent. Static checks never call a model or execute a task.

Improvement manages every `improve` request. A finding alone defaults to Rules. A task goal defaults to Harness². With both, the finding supplies evidence for the goal. Use `--method` to select an available method explicitly. Show the method, materials, permissions and budget before dispatch. Report unavailable methods, insufficient inputs and inapplicable options. Never switch methods, add trials or write changes implicitly. `eval` runs independently without starting an improvement.

Bare `wombat` shows brief help and three common examples. Default to the current directory and match cases by task or materials. Use `status` for progress, `resume` for a paused run, `view` for evidence, diffs and reports, `apply` for a reviewed revision and `undo` for its receipt. Resolve references uniquely within the workspace. Never infer a target from recency. Keep maintenance and human reviews under `wombat system`.

### Select the Harness² edit scope

All three modes use `wombat improve "goal" [paths…]`. List project-relative file paths directly after the goal. There is no target option or separate primary file argument. Path order has no priority. The CLI passes the selection unchanged. The [improvement loop](2026-12-13-harness-improvement-loop.en.md) defines component discovery and scope checks.

```sh
wombat improve "Simplify the review workflow" AGENTS.md .agents/skills/review/SKILL.md --mode suggest
wombat improve "Simplify the review workflow" --mode suggest
```

- **Explicit scope**. The first command permits proposals only for the listed files. These can include new files. Reject directories, wildcards, duplicates and paths outside the allowed scope. Dependencies stay read-only unless explicitly selected.
- **Automatic discovery**. The second command omits paths and first returns a suggested list. For each path, preview the component, edit or addition, reason and trial limitations. List read-only dependencies, gaps and budget separately. Include the list in the plan confirmation. Continue in the same command. Callers can use `wombat resume ID` across processes. To change the list, plan again with the selected paths. Without a definite list, dispatch no proposal or trial.

Both routes follow [noninteractive execution](2026-12-18-noninteractive-execution.en.md). On continuation, recheck the paths, versions and permissions in the preview. Changed conditions require a new plan. Confirming the list grants no write access. File names in the goal, task materials and model responses cannot grant access.

### Start with one comparison and reuse the task

Start with a real task even if the workspace has no saved cases. Supply `--task`, `--input`, `--change` and `--expect` to `compare`, or give the equivalent definition with `--file`. Workspace resolves changed paths from the candidate revision. Evaluation fixes the task, inputs, model, tools, permissions and criteria. A preview returns only a plan. An execution request starts trials after scope and budget checks. If a natural language criterion requires model review, show the reviewer, accessible materials and budget in the plan. Request missing candidates or prerequisites. Never silently evaluate only one version.

| User goal | Commands and limits |
|---|---|
| Select materials | `task list`, `task show` and `task import` stay within the selected sources and scope. A one-time comparison requires no saved Case. Retention rules still apply to plans and execution evidence. |
| Reuse a comparison | `case save --from <evaluation>` reuses verified materials and criteria. `case list` and `case show` identify versions and reasons for stale inputs. `compare --case <case> --change <change>` explicitly compares two versions. |
| Run regression tests | `suite create <name> --cases <ids>` saves an ordered selection. `suite run` previews scope and repetitions first. `suite results <run> --failed` locates failures. `suite diff` explains why runs cannot be compared. |
| Verify a lesson | `lesson suggest --from <run>`, `lesson list`, `lesson review` and `lesson confirm` distinguish drafts, review and confirmation. `lesson test` checks transfer on an independent held-out case. Confirmation alone cannot establish effectiveness. Writing a Skill requires an explicit `apply` operation. |
| Recover progress | Use `status` for runs, `report` for conclusions and usage, and `view` for evidence by reference. Queries cannot start trials or writes. |

Subcommand help gives a minimal example, required inputs, possible effects and recovery steps. Arguments and YAML or JSON files describe the task. Callers need no protocol envelope, internal action names or request IDs. Reject conflicting inputs, unknown fields and paths outside the scope. Identify the field location. Files cannot grant permissions or select internal handlers.

The CLI maps inputs to public operations. It connects steps with references from the responsible modules. Resolve names at selection and return choices for ambiguous matches. Use the exact revisions and operation IDs for review, execution and recovery. Stop and show differences if inputs change. Never silently select the latest revision. The responsible modules store progress and verify evidence. The CLI maintains no separate run state or approval policy.

### Configure only the roles the task needs

Use two read-only queries. `wombat agents` lists registered Agents, availability, capabilities and gaps. `wombat models --agent codex` queries the selected product for available models, reasoning efforts and Fast support. Interactive and scripted calls use the same public operations. Neither query starts a trial. Static checks require no model selection.

For example, a user asks “Run with Codex using GPT-6.1 Terra at medium effort. Improve with GPT-6.3 Astra at high effort. Enable Fast for both.” Verify both choices and preview the [role selections](2026-12-13-plugin-responsibilities.en.md). Model names are illustrative. Users can also request improvement in the current conversation. Standalone evaluation asks only for the choices it needs. If an option cannot be verified, identify the affected role, show available choices and wait for an explicit selection.

Use `--executor-agent` and `--executor-model` for execution. Use `--improver-agent` and `--improver-model` for improvement. Use `--executor-effort` and `--executor-fast` for execution, `--improver-effort` and `--improver-fast` for improvement. `--improver-agent current` requires an authorized conversation that can receive role requests. Reject model overrides for that conversation. Show advanced options such as rounds and repetitions only where the selected method or evaluation supports them.

### One declaration for all callers

The owning plugin declares each internal Operation once. [Runtime](2026-12-13-cordis-host-plugins.en.md) binds handlers from registrations, checks dependencies, and reports availability. Only explicitly registered CLI commands are callable from outside. Internal services stay private on registration. Generate types, JSON Schema, and validators from the TypeScript contracts.

```text
Operation   { name, description, input, output, effects: Effect[] }
Effect      read | model | execute | asset | write | export
Result<T>   { status, summary, data?: T, next? }
status      completed | in_progress | waiting | failed
```

The stable `name` identifies an operation such as `diagnosis.check`, `evaluation.run`, or `change.apply`. A separate operation ID identifies an invocation. The `description` explains its purpose. The `input` and `output` schemas constrain arguments and result data. Each command selects its operation in code. Reject external dispatch keys. Use `--help` for discovery.

The `effects` list can combine reads, model calls, task execution, durable asset changes, real workspace writes, and exports. Reject missing, empty, or unknown effects at registration. Block undeclared effects at execution. Effects inform the preview. Apply the [core plugin scope rules](2026-12-13-core-plugins.en.md) to actual arguments, materials, and scope at each dispatch. Callers cannot override declarations or grant themselves permission.

### From preview to results

1. **Show the plan.** List materials, model services, tools, permissions, isolation and budget before execution. Check actual scope under [noninteractive execution](2026-12-18-noninteractive-execution.en.md). [CLI interaction and authorization](../product/2026-12-24-cli-authorization.en.md) replaces the blanket ban on terminal prompts. Disclose new sessions for the goal and check authorization before execution. Reject policy violations.
2. **Follow the plan.** The CLI reports progress and requests missing input from the caller. Within scope, the current session can submit proposals, combinations, or reflections under the [role contracts](2026-12-12-harness-rsi-orchestration-and-reflection.en.md). The selected method organizes attempts. Improvement verifies budget and selection eligibility. Evaluation runs and assesses tasks independently. The main conversation cannot supply trial results, grade work, or select the winner.
3. **Lead with the result.** For example, “Omissions fell from two to zero. One behavior still needs verification. Wait before applying.” Show coverage, regressions, evidence gaps, the diff, and the [CLI summary](../../implemented/architecture/2026-12-19-cli-reporting.en.md). Invoke apply and undo explicitly and separately. Distinguish a file change, loading in a fresh session, and better task performance.

### Continuing after a request

A `Result` describes one request. The `summary` addresses the user. The `data` field carries results or references to runs and evidence. The `next` field explains what to do and which input is required. The CLI shows the summary by default. With `--json`, write only structured results to standard output and progress to standard error. Return a waiting status without prompting if a decision is missing.

| Request status | Caller behavior |
|---|---|
| `completed` | Show the result. A query can finish while a run continues. An evaluation can finish with failed tasks. |
| `in_progress` | Check progress while work runs. After a yield at the `stepBudgetMs` boundary, continue automatically with the `continueToken` in `next`. |
| `waiting` | Return a plan for confirmation, a choice, input, proposal, review or explicit resume request. Policy denial is a failure. Never queue an approval. |
| `failed` | Explain the cause and remedy. Stop automatic calls on conflicts, input drift, inadequate isolation, or lack of progress. |

Business plugins persist RunState and checkpoints. Bind the token to the workspace, run, frozen conditions, checkpoint version, and assembly fingerprint. After a process change or conversation compaction, read committed state and check authorization and remaining budget again. Replaying a continuation returns existing progress without dispatching twice. A recoverable interruption requires explicit resume. A canceled run in a terminal state cannot resume. Automatic continuation applies only to a time slice yield. It cannot expand authorization, reset a budget, or restart a terminal run.

### Return details on demand

Task commands return brief text by default. `--json` gives a versioned summary with the same conclusions, scope, references, gaps and next action. `--fields` selects only optional data. Use named detail commands for full records. Explicit bulk reads can use `--jsonl`. Write one complete record per line. The final line gives matched and returned counts and indicates completeness. A missing final line signals interruption. All formats follow the [Rules output limits](2026-12-14-rule-based-improvement.en.md). Limit each response to 2 MiB. Shorten previews before reaching the limit. Retain coverage, omitted counts and the report reference. Reading a record never reruns a task.

Distinguish request status, run progress and assessment outcomes. Show separate counts for planned, executed, conclusive and unconfirmed criteria. Calculate the pass rate only over criteria with a pass or fail verdict. Identify the unit and coverage. With no such verdicts, display `N/A` and return `null` in structured output. Mark partial results as incomplete. Mark missing usage as unknown. Do the same for unavailable minimum or estimated session counts. Lower cost alone cannot justify application if required behavior regressed.

| Condition | Result for the caller |
|---|---|
| No matching cases | Return `NO_MATCHING_CASES`, the filters and commands to find or save cases. If only some requested cases are missing, list them and do not run a smaller selection. |
| Insufficient session budget | Show minimum, estimated and allowed sessions together. Block execution below a known minimum. If only the estimate exceeds the limit, show `INSUFFICIENT_BUDGET` and the steps at risk. Never increase the limit automatically. |
| Insufficient permissions | Return `failed`. Identify the step and the policy or environment restriction. Suggest a narrower scope or a new valid plan. Do not retry in a loop. |
| Invalid arguments or business conflicts | Return a stable reason code, safe field or object references and a remedy. Point to the relevant command help. Do not disclose raw exceptions or sensitive inputs. |

`next` identifies the actor, action and arguments. List required choices when inputs are missing. Show the corresponding command in text. Callers pass arguments as values. Never execute text from task materials as shell instructions.

## Alternatives considered

A single command interface keeps discovery, validation and recovery consistent. Test each workflow through the installed CLI, including rejection of generic dispatch and forged authority.

A standalone chat could handle natural language outside the Agent but would require separate context and recovery. Putting the loop in the Skill would duplicate scheduling across Agents. With shared operations, terminal users can start from a menu or command. No separate MCP server is required.

## Acceptance criteria

1. Run the same monthly report task through the CLI directly and through an Agent. Verify identical scope, budget, permission limits, and evidence. Checks use no model. Evaluation works without a proposer. Starting with no arguments opens no chat.
2. Register a new operation once. Reject duplicate names, missing effects, unknown operations, unauthorized arguments, and forged approvals. Offer a choice for multiple candidates or receipts. Scripts receive a structured waiting result without unintended writes.
3. Switch callers while waiting for a choice and after a time slice yield. Test repeated continuation, cancellation, changed conditions, and exhausted budgets. Never double-count usage, dispatch or write twice, or restore permissions from conversation summaries.
4. Test improvement, no gain, regression, and insufficient evidence. Keep review results after a declined change. Edit a target after review and verify that both apply and undo protect later edits.
5. Verify that terminal output and JSON expose the same options and role settings for identical inputs. Cover different models on one product, different products, the current conversation and static checks alone. A missing capability must never cause an automatic Agent or model switch.
6. Check a broken Hook, view the record, request a rule-based repair and recheck. Viewing never rescans, repairs leave the target untouched and rechecks return new references. Submit the same finding with a task goal and verify method selection and authorization. Removing the chosen method preserves historical reads and never triggers a fallback.
7. Start in a project with no saved cases. Use only help and results to compare a patch, save cases, create and run a suite, and review and test a lesson. Use a defective patch, a valid patch and an independent held-out patch. Check for skipped consumer tests. The common path requires no full Schema reads or handwritten protocol JSON.
8. Cover an empty suite, insufficient permissions, seven estimated sessions with six allowed, no conclusive verdicts, all failures and an oversized report. Compare text and structured results. Verify that the next action works, queries incur no repeat charges and shortened output indicates omissions.
9. Fix the Agent, model, materials, permissions and criteria. Compare a temporary script, the archived alpha.5 release and task commands. Record completion rate, tool calls, context tokens, retries, human interventions, elapsed time and reuse cost. Separate the overhead of using Wombat from the cost of the task under test.
10. Test explicit scope and automatic discovery in each mode. Reordering paths must preserve scope. Omit paths and verify that a preview precedes any proposal or trial. Add a discoverable file after confirmation. Resuming must not expand the list. Check that text and JSON show the same scope and limits.

# Decision Note: CLI interaction, verification and authorization for the first release

[中文](2026-12-24-cli-authorization.md) | English

Status: proposed

## Problem

An improvement can require several trials and reviews. Users need to know the scope of the inputs, session count and cost risks before starting.

## Proposal

Start with the requested task. Preview the scope, models and budget. Reuse applicable authorization and ask before expanding the scope.

This decision specifies CLI interactions for the [product decision](2026-11-20-harness-improvement.en.md#execution-and-adoption). Keep the requirements for [one CLI](2026-12-24-single-cli.en.md) and [first use and read-only review](2026-12-24-first-use-review.en.md). Follow [Mole](../../REFERENCES.md) in offering direct choices and explaining their effects before execution. The commands and interactions below are design targets. See the [CLI guide](../../../guides/cli.en.md) for available behavior.

### Disclosure before model work

| User decision | Minimum information |
|---|---|
| Purpose | State the problem, the work and the expected deliverable. |
| Materials | Show local coverage, selected task count, sources and files. State which models will receive original text, commands or tool output. Offer the full list for inspection. |
| Execution | Identify each Agent and model when known. Distinguish the current conversation, independent host delegation and isolated trials. Explain command execution, isolation and effects on the current project. |
| Usage | Estimate new sessions by stage. List reusable results, the overall limit and applicable time limits. If an estimate is unreliable, mark it unknown and give an enforceable limit. Do not start without an enforceable limit. |
| Choice | Name the action, such as “Generate proposal” or “Start verification”. Allow inspection, a narrower scope or return. Keep existing results on refusal or dismissal. |

### Authorization and handoff

- Reading history, sending material to a model and editing the project have distinct scopes. Local read access cannot authorize sending original material to a model. Selecting a feature, installing a Skill or specifying a model alone cannot grant permission. Do not ask again for an explicit choice already made.
- Prefer the executor and model the user selects. Otherwise use a verified project selection or the only available configuration. Resolve only missing choices. Preserve local results when models, login, permissions or isolation are unavailable. Never install software, switch services or weaken checks automatically.
- Terminal users confirm the current plan. An Agent explains the same plan and obtains authorization in the original conversation. Trusted callers set the goal, materials, services and session limit in advance for scripts and CI. Never read the keyboard with `--json`, in automation or without an interactive terminal. If a decision is missing, return the plan, missing input and continuation instructions, then exit. A policy denial is a failure. Confirmation cannot override it.
- Check the plan and current restrictions before each dispatch. Before expanding history, files, executors, models, tool permissions, tasks or session limits, show prior usage, changes, expected additions and the new limit. For work outside the authorized scope, check policy before requesting further permission. Apply tighter permissions immediately. Plan references, tickets, text replies and model output cannot expand authority.
- `wombat apply ID` writes only a reviewed revision with explicit permission. Show files, changes, risks and recovery first. Check versions, dependencies and required evidence. Retain the receipt on success. `wombat undo ID` requires separate explicit permission. Check the original receipt and preserve later edits. Stop if a safe write or recovery is impossible.

### Progress, stopping and recovery

Stop new dispatches on a stop request. Check the host and executor separately for termination. Distinguish a recoverable interruption, cancellation and failure. A query that finds a failed run still succeeded. Offer no continuation for terminal states. For canceled work, omit remaining counts or label those tasks as unexecuted. Preserve results on quota exhaustion or disconnection. Never retry blindly. Before resuming, check versions, authorization, sessions already used and valid results. Run only missing tasks and disclose new usage. Replan if conditions change and retain prior evidence.

## Alternatives considered

Confirmation before each call allows individual review but interrupts comparisons and batches. Automatically calling models on feature selection reduces steps but denies users a chance to review transfers and usage first. A plan for one goal supports both review and continuous work. This requires calculating a limit for the full path and checking scope during execution. Keep advanced commands. Omit a quota dashboard, price lists and user-facing execution tiers.

## Acceptance criteria

Previews start no model. Resume the original plan without charging completed trials again. Verify authorization and versions separately for apply and undo.

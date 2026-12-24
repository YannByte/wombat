# Decision Note: CLI interaction, verification and authorization for the first release

[中文](2026-12-24-cli-authorization.md) | English

Status: proposed

## Problem

Developers want to know what to improve in a project. Asking them to choose a mode, executor and budget first delays local results. Starting an investigation immediately can send original records to a model and consume more resources than the user expects. One task can require several execution and review sessions. A task count alone cannot predict cost.

## Proposal

**Use the v2.6 prototype journey as the first release target.** Organize the menu around user goals. Show local results in the terminal and offer the offline report on request. Group model work into one plan per goal. Explain its scope and new sessions before execution. If matching permission exists, present the plan and continue. Stop before expanding the scope and obtain additional permission. Stop after an explanation or draft if that satisfies the request.

This decision specifies CLI interactions for the [product decision](2026-11-20-harness-improvement.en.md#execution-and-adoption). Keep the requirements for [one CLI](2026-12-24-single-cli.en.md) and [first use and read-only review](2026-12-24-first-use-review.en.md). Follow [Mole](../../REFERENCES.md) in offering direct choices and explaining their effects before execution. The commands and interactions below are design targets. See the [CLI guide](../../../guides/cli.en.md) for available behavior.

### Scope of replacement

The following conflicting provisions and acceptance criteria no longer apply. Keep other capabilities and safety constraints.

This specification replaces the four-item home menu, the persistent tabs in Improve and History, and their acceptance criteria. Example projects, tasks, session counts and shortcuts in the prototype do not define product data, fixed quotas or new CLI flags.

- [Direct execution](../../implemented/product/2026-12-22-cli-workflow.en.md) retains single-command operation and optional preview. Run model work directly only after disclosing the plan and verifying permission. No separate confirmation is necessary for each trial.
- [Noninteractive execution](../architecture/2026-12-18-noninteractive-execution.en.md) no longer prohibits all prompts or permits sending original material or calling a model solely because the caller selected an operation. Keep trusted policy, the intersection of permissions and unattended execution. Keep approval queues out of Wombat.
- [Operations](../architecture/2026-12-13-host-operations.en.md) no longer require terminal users to select a command or manually resume after file discovery. Allow confirmation within the command. Keep explicit edit scope, isolation, evidence checks and recovery across processes.

### First release menu and direct commands

**The home menu contains only Diagnose, Improve and History. Evaluation remains an independent capability.** Diagnosis and improvement use it as needed. History can continue verification. Users can run `wombat eval` on one version or `wombat compare` on two existing versions. Neither command requires diagnosis or a new candidate. Agents, scripts and CI can call the same capabilities directly.

When a user runs `wombat` in an interactive terminal, perform only lightweight identification. Show the project, actual path and detected host. In a subdirectory, identify both the working directory and project root. If the project is ambiguous, offer the candidates or let the user specify a directory. Read no project history before selection. Explain how Wombat identified a project without Git. On a project switch, check the scope again. Never transfer another project's permissions, plans or records.

| Menu action | At entry | Available next steps |
|---|---|---|
| 1 Diagnose | Show the project, source, time window and local processing scope before selection. Offer Files only. | Inspect a finding, select another one or test an improvement. |
| 2 Improve | Focus an empty input. Offer optional examples. Do not preselect a goal or a set of files. | Review the proposed edits and checks. Draft and test, or request only a draft. |
| 3 History | Show pending work and other records for this project. | Inspect evidence, resume, retest, apply, follow up or undo as the record permits. |

**Choose a feature on the home menu only.** Once inside, show the current location and back key without repeating the menu. Diagnose starts checks immediately. Improve focuses the goal field. History opens the list. Start an improvement from a finding or retest from a record. Return to the original selection. Go home to switch to an unrelated feature.

Support number keys, arrow keys and Enter on the menu and lists. Keep the selection, details and report aligned. While editing or searching, treat numbers and letters as text. Esc ends editing first, then goes back one level at a time. Q returns home or exits as labeled. Use ? for help. During execution, show the stop key. Esc or Ctrl+C requests a stop without switching features. Opening the menu must not read conversations, call a model or start a full scan.

With a clear project, goal and scope, allow at most three user decisions in each routine flow. For Diagnose, select the stated scope, approve Draft and test, then decide whether to apply after review. For Improve, open Improve, enter the goal and approve the plan, then decide whether to apply after review. For History, open History, select a record, then take or confirm the requested action. Users can stop after viewing results.

Count required choices. Exclude typing, cursor movement and paging. Count each additional confirmation, mandatory preview and prompt to continue. Require no mode selection, separate trial approvals, report visit or manual resume. Resolve ambiguous scope or goals, permission changes, retests and undo separately when necessary. Keep all required checks.

Direct commands skip the menu. Complete the work in the same command when inputs and permissions suffice. If no command is given in a noninteractive environment, return help. Routine use requires no Case creation, plan file, algorithm selection or manual ticket transfer. Keep advanced commands. `--dry-run` previews known conditions without trials, project edits or a resumable task. `--help` displays help directly.

### From a finding to verification

**Diagnosis.** By default, `wombat diagnose` reads only current project files. Files only has the same effect. If the menu explicitly offers a local review of this project's completed Codex tasks from the last seven days, selecting it authorizes only that local scope. An undisclosed scope, project selection alone or a general question in chat grants no history access. Do not ask again for `--history 7d` when the source is clear.

When the evidence supports it, lead with one issue the developer can address in the workspace. Explain frequency among relevant tasks, possible impact, priority and how to test it. Distinguish current files, the version actually used at the time and task outcomes. Give a representative example, a potential counterexample and an explanation to check. Necessary retries, mandatory checks and host failures alone do not establish a workspace fault. Show analyzed and skipped counts in the terminal. Explain exclusions in the report. Distinguish no samples, inaccessible sources, partial coverage and no change needed.

Every finding must open individually. Selecting another finding updates the heading, materials, plan, session count and report location. If a change can be tested, offer to draft and compare it. If there is only a lead, review the relevant task first without editing files. If the result remains uncertain, explain what is missing and how to verify it, or stop. Let the user return to the same list and select another item.

**Improvement.** From diagnosis, carry forward the selected issue, goal and requirements to preserve. For direct entry, accept the user's own goal. Show the expected behavior, timing, scope, exclusions, editable files, read-only dependencies and acceptance checks. Preserve a request for checks before a commit. Checks after editing alone do not satisfy it. If the plan cannot cover a constraint, explain the difference and let the user correct it or stop. Never silently substitute a similar example.

Show the plan as the user types. Require no separate submission to preview it. Typing, pasting, accepting input method candidates and pressing Enter only edit or submit the goal. Authorize the model plan with Y after editing or by explicitly selecting Draft and test. Recalculate scope and usage after changes. Use local rules for drafts when possible. Explanations and drafts can use visible facts from the current conversation. Label that source. A draft cannot prove independent verification.

**Evaluation.** Show the original task, adjacent tasks to protect and relevant counterexamples outside the intended scope. Allow adjustments before execution and recalculate sessions. Match tasks, versions, rules, models, tools and environment. For one version, report the scope and checks that passed. Do not claim improvement over an untested version. For comparisons, identify both sides, such as Last commit versus Current files or Current files versus Draft. Separate improvements, unchanged results, regressions, unresolved issues and unknowns. Use the following rules.

| Result | Recommendation and action |
|---|---|
| Goal improved, required checks passed and protected behavior retained | Show the exact revision, risks and changes. Recommend adoption. Do not write changes already present in the working files. |
| Critical regression | Recommend keeping the original. Identify the lost behavior and offer a revision. Preserve confirmed gains and acceptance criteria. Compare the new revision across the full task set. |
| Required evidence missing | Name the behavior that cannot be verified. If conditions still match, retest only the affected tasks. Compare both versions as needed and obtain independent review. Identify the source of reused results. |
| Both regressions and unknowns | Show them separately. Resolving an unknown does not clear a known regression. Recommend adoption only when all critical conditions hold. |

If changes to goals, inputs, versions, rules or environment invalidate evidence, explain the impact and replan the affected checks. Never weaken acceptance criteria or count skipped tests as savings. Check remaining permission for revisions, retests and recovery. Show additional and cumulative session limits before new calls.

### History and read-only review

Scope `wombat history` and the History screen to one project. List resumable work, pending verification, retests and changes awaiting application first. Sort other results by time. Show the operation, goal, time, versions, state and stable ID. Group related runs but keep each one accessible. Filter by state and search by goal, file, run ID or undo ID. Keep the list position on return. Clear prior filters when entering from home. Offer diagnosis for empty history and clear filters for an empty search.

Link the original result to later revisions, retests, writes and reversals. For applied changes, label the versions Before application and Applied version. Viewing `wombat report ID` or exporting a [read-only snapshot](2026-12-24-first-use-review.en.md) must not read new host history or start trials. Select a new history range for follow-up after adoption. A write receipt cannot prove that the new instructions loaded or changed behavior.

### Disclosure before model work

| User decision | Minimum information |
|---|---|
| Purpose | State the problem, the work and the expected deliverable. |
| Materials | Show local coverage, selected task count, sources and files. State which models will receive original text, commands or tool output. Offer the full list for inspection. |
| Execution | Identify each Agent and model when known. Distinguish the current conversation, independent host delegation and isolated trials. Explain command execution, isolation and effects on the current project. |
| Usage | Estimate new sessions by stage. List reusable results, the overall limit and applicable time limits. If an estimate is unreliable, mark it unknown and give an enforceable limit. Do not start without an enforceable limit. |
| Choice | Name the action, such as “Start investigation”, “Generate proposal” or “Start verification”. Allow inspection, a narrower scope or return. Keep existing results on refusal or dismissal. |

A model session can contain several requests. Count historical tasks, tasks sent to models, new sessions and actual usage separately. Drafting in the current conversation adds no independent sessions but can still consume model resources. Count all new sessions in the plan, including exploration, composition, independent review, aggregation and permitted retries. Count each session once when it starts, even if it fails or is canceled. Mark missing usage as unknown. Do not infer a bill or balance.

For example, running three tasks once on each version adds six trial sessions. One candidate session and one separate review bring the total to eight. If three valid baseline results are available, show three reused results and five new sessions. These counts depend on the plan. They do not set default limits.

For example, a user asks about repeated checks. The terminal and Agent give the same explanation before execution.

> Wombat screened 40 tasks locally. Codex will receive the original text of 2 selected tasks, their tool output and related script excerpts to identify avoidable checks. Expect 2 new sessions with the selected model, with a limit of 2. This read-only investigation leaves the project unchanged.

The user can start the investigation, inspect both tasks or return. Show the verified model name when available.

### Authorization and handoff

- Reading history, sending material to a model and editing the project have distinct scopes. Local read access cannot authorize sending original material to a model. Selecting a feature, installing a Skill or specifying a model alone cannot grant permission. Do not ask again for an explicit choice already made.
- Prefer the executor and model the user selects. Otherwise use a verified project selection or the only available configuration. Resolve only missing choices. Preserve local results when models, login, permissions or isolation are unavailable. Never install software, switch services or weaken checks automatically.
- Terminal users confirm the current plan. An Agent explains the same plan and obtains authorization in the original conversation. Trusted callers set the goal, materials, services and session limit in advance for scripts and CI. Never read the keyboard with `--json`, in automation or without an interactive terminal. If a decision is missing, return the plan, missing input and continuation instructions, then exit. A policy denial is a failure. Confirmation cannot override it.
- Check the plan and current restrictions before each dispatch. Before expanding history, files, executors, models, tool permissions, tasks or session limits, show prior usage, changes, expected additions and the new limit. For work outside the authorized scope, check policy before requesting further permission. Apply tighter permissions immediately. Plan references, tickets, text replies and model output cannot expand authority.
- `wombat apply ID` writes only a reviewed revision with explicit permission. Show files, changes, risks and recovery first. Check versions, dependencies and required evidence. Retain the receipt on success. `wombat undo ID` requires separate explicit permission. Check the original receipt and preserve later edits. Stop if a safe write or recovery is impossible.

### Progress, stopping and recovery

Use a terminal menu (TUI) at entry and continuous output as work runs. Keep each stage in the same terminal. Use one unit for primary progress, such as step 5 of 10. Show the action, target, elapsed time and stop key. During a wait, identify the pending response and time spent waiting. When totals are unknown, report the stage and known progress. Keep tasks, trials and sessions started available separately. Lead results with the conclusion, impact and available next action. Include actual usage and a path to evidence. Both terminal languages, Agents, structured results and reports share the same facts.

Stop new dispatches on a stop request. Check the host and executor separately for termination. Distinguish a recoverable interruption, cancellation and failure. A query that finds a failed run still succeeded. Offer no continuation for terminal states. For canceled work, omit remaining counts or label those tasks as unexecuted. Preserve results on quota exhaustion or disconnection. Never retry blindly. Before resuming, check versions, authorization, sessions already used and valid results. Run only missing tasks and disclose new usage. Replan if conditions change and retain prior evidence.

## Alternatives considered

Four entries make evaluation easy to find but force users to decide whether to start a separate evaluation. Three entries let users start with a problem, a goal or prior work. This requires explicit verification, revision and retest actions in results. Keep independent evaluation discoverable in command help. Persistent tabs make switching easier but take terminal space. Number shortcuts can also interfere with input. A home menu alone requires a return trip for unrelated features. Keep actions related to the current result available in place.

Confirmation before each call allows individual review but interrupts comparisons and batches. Automatically calling models on feature selection reduces steps but denies users a chance to review transfers and usage first. A plan for one goal supports both review and continuous work. This requires calculating a limit for the full path and checking scope during execution. Keep advanced commands. Omit a quota dashboard, price lists and user-facing execution tiers.

## Acceptance criteria

1. Start in a project root, a subdirectory, a non-Git project, a directory with multiple candidates and an ordinary folder. Show exactly three entries. Opening or switching projects must not read chats, start models or edit files. Allow file checks without a model. Compare Files only with default `wombat diagnose` for identical scope and results. With explicit history scope, complete the ordinary diagnosis, verification and application path in at most three decisions.
2. Select one project, source and history window. Select only two tasks from a larger set. Verify separate counts for local analysis, tasks sent to models and new sessions. Refusing investigation sends no original text and starts no sessions. Show existing evidence even when selection is empty.
3. Test drafts alone, two supplied versions, combined improvement and verification, and single-version evaluation. Check the eight-session and five-session examples. Disclose materials and totals before the first dispatch. Complete the work with one confirmation. Stop before exceeding the limit, adding materials or changing models.
4. Compare one goal in Chinese and English, narrow terminals, the original conversation, unattended scripts and CI. Never repeat valid confirmation. Missing authorization returns an actionable plan without blocking automation. Explicit denial, forged authorization, stale references and duplicate submissions trigger no new dispatch.
5. Interrupt six trials after four finish. Run only two more when conditions match. Repeated recovery dispatches no duplicate work. Test cancellation during execution, model unavailability and execution failure separately. Check terminal states, usage, partial evidence and available actions.
6. Raise the overall score while regressing a required check. Then remove key evidence. Neither case permits an adoption recommendation. Test apply, refusal to undo, later edit conflicts and a newly authorized follow-up. Read-only review starts no additional sessions.
7. Use 500 tasks with 462 analyzed, 38 excluded and 12 findings. Check each heading, task, source selection, plan and report. Use arrows, number keys and Enter to select a later finding. Never continue with the first one by mistake. An investigation alone must not generate edits.
8. Type Chinese immediately after entering Improve. Request type checks before a commit while retaining existing tests, then skip type checks for docs-only changes. Include an unsupported constraint. Check commit timing, a mixed edit and the stop reason. Pasting, input method selection and Enter must not dispatch model work. Start new sessions only after explicit authorization.
9. Test 5 files, 80 changed lines and 20 tasks. One draft, 20 trials per version and one independent review require at most 42 new sessions. Include 4 improvements, 12 unchanged tasks, 3 regressions and 1 unknown. Retesting only that task uses at most 3 new sessions for both versions and review. Keep the known regressions visible. After revising instructions, verify all 20 tasks again and retain the prior result.
10. Group 100 records by goal. Search by file, an individual run ID in a group and a newly issued undo ID. Resume, retest, inspect both versions of an applied change and confirm undo from History. Clear filters on fresh entry from home. Edit a reviewed file before apply or undo and verify that later edits survive. These counts are acceptance examples.
11. Open all three features from home. Check the location and back key. Verify that the menu does not repeat. Type 1, 2 and 3 in the goal and search fields without losing focus. Start an improvement from a finding and a retest from History without returning home. Count decisions for all three routine paths.

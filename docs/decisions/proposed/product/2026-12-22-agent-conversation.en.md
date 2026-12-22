# Decision Note: Use Wombat in an Agent conversation

[中文](2026-12-22-agent-conversation.md) | English

Status: proposed

## Problem

Users already work in an Agent conversation. They should be able to understand a mistake, see an edit or check a result without choosing a command or repeating the context.

## Proposal

Follow the [user journey](2026-12-22-goal-driven-improvement.en.md) in the current conversation. [Native](../architecture/2026-12-22-native-distribution.en.md) delivery depends on the host. The official Skill guides the host. Users can also choose the [standalone CLI](../../implemented/product/2026-12-22-cli-workflow.en.md).

### First use and three ways to start

Prefer the Wombat Plugin in Codex. Hosts with only Skill support use a standalone Skill. Start with “Use Wombat to improve how you work in this project.” Users need no pasted prompt or prepared suite. For a broad goal, find one behavior that authorized evidence can verify. If evidence is missing, ask for an example task to improve.

| Entry | Example | Expected Agent response |
|---|---|---|
| Explicit invocation | Select the Wombat entry in the host (for example, `$wombat:wombat` in the single-entry Codex Plugin) and enter “Verify these two instruction versions.” | Use the host selector to invoke the specified Skill. If only the name is present and context supplies no goal, ask what to improve. Do not start diagnosis by default. |
| Naming Wombat in conversation | “Use Wombat to verify these two instruction versions.” | Reuse both versions. If the Skill did not load, explain what the available material establishes. Show how to select the Skill explicitly when necessary. |
| Implicit activation | “Why did you skip tests again?” | Address the original task first. Skip routine coding, isolated errors and copy edits. Make one suggestion only if the conversation supplies specific evidence. Wait for consent. For example, “I ran the tests. Shall I use Wombat to check whether an explicit testing requirement helps?” |

The host determines selector syntax. Naming Wombat expresses intent but cannot establish Skill loading. Implicit activation depends on host visibility and matching. It is not guaranteed. Never change host settings without permission to increase activation. If activation fails, users can name Wombat, select the Skill or use the CLI directly.

### Core Skill prompt

> Address the original task first. When the user selects the Skill, names Wombat or accepts a suggestion, read the guide for the current action. Explain or draft in conversation when possible. Use only `wombat-native` for business operations. Explain the impact of missing capabilities without switching interfaces automatically.
>
> Answer the user’s actual question in their language. Use visible facts first. If the user wants an edit, show the difference. If a revision exists, use it. Verify only within authorization.
>
> State what changed, the main risk and what the evidence shows. Label untested behavior. Stop when the request is satisfied. Do not offer another step by default.
>
> Check permissions for history, delegation, model calls and sending material. Before writing, show the exact edit and risks. Apply only after explicit approval. Keep the receipt. Undo requires separate approval.

### Requirements

**R1. Entry and triggers.** Explain this turn from visible facts without requiring an installation check or a command. Check capabilities when a business operation is needed. For either a Plugin or a standalone Skill, if `wombat-native` is missing or incompatible, identify the blocked step and explain recovery for that component without requiring the user CLI. If execution is unavailable, explain the limit and a feasible next step. Never read history to find a trigger. Continue the original task after refusal. A later explicit request can start a new operation.

**R2. Read guides on demand.** Use context and native capabilities under the [Host Native decision](../architecture/2026-12-22-host-native.en.md). The Skill handles activation, routing, interaction and permission reminders. Read the [bundled guide](../architecture/2026-12-22-skill-references.en.md) for the current action from the loaded official Skill directory. Switch when the action changes. Prioritize the explicit goal when intents overlap. Users need no preliminary diagnosis, file selection or command entry.

Business plugins supply specialist methods and evidence requirements. Agent plugins supply host details. The Skill includes the static guides. For a role assignment, obtain the instructions, authorized material and return requirements from the responsible plugin for this task. Keep instructions separate from evidence. The Skill must not assemble specialist prompts or pass correction history or its guides to independent trials.

| Scenario and request | Guide and operations as needed | Decision |
|---|---|---|
| Repeated correction. “Why did you skip tests again?” | `references/diagnose.md` · Address the original task first. Distinguish verified omissions in this turn, retries and missing records. Request diagnosis only for missing configuration or historical evidence. History needs separate permission. | Stop here for a question about this turn. Check historical coverage and gaps before claiming recurrence. |
| Proactive improvement. “Improve releases and report installation failures accurately.” | `references/improve.md` · Identify editable scope and required behavior. The current Agent can draft and register that revision as needed. Request engine exploration when authorized. | Mark drafts unverified. When selection is required, check independent verification of the selected revision. If selection or a critical requirement fails, keep the original or revise and retest. |
| Effect verification. “I shortened the instructions. Do type checks still run?” | `references/compare.md` · Check existing reports first. Compare the supplied pair when new evidence is needed. With one version, assess current behavior without inferring a gain. | Check required behavior first. Generate no new candidate unless requested. |
| Skill activation. “Why does editing a title start a code review?” | `references/skill.md` · Check the description and scope first. To verify, compare positive, negative and explicit requests. Record load evidence and gaps. | Decide whether to narrow the description and repeat the same requests. Evaluate the output separately before judging review quality. |
| Retaining a practice. “Always include migration steps for breaking changes.” | `references/lesson.md` · Extract a practice with a source, counterexample and invalidation condition in conversation. On request, register a draft Lesson or save a repeatable Case with its criteria. | Confirm the specific lesson version. Use new material to compare outcomes with and without the lesson. Confirm any new version after verification. Saving a lesson leaves project instructions unchanged. |

**R3. Scope and authorization.** Follow [caller authorization](../architecture/2026-12-18-noninteractive-execution.en.md) and [privacy rules](../../../reference/privacy.en.md). Default static diagnosis reads no history and calls no model. Permission to read history excludes sending material to a model. When permission is missing, describe materials, executor and scope in one request. Run directly when authorized and ready. No preview and resume sequence is required. Request optional previews where supported. “Use this conversation only” excludes delegation and independent model calls. Obtain authorization before expanding scope.

**R4. Progress and interruption.** For long runs, report stage changes, risks and requests for input. Use actual completion counts. After interruption, retain the run reference. State what finished, what did not run and whether the run can continue. Distinguish host and Wombat stop states. Check status before resuming to avoid duplicate work. If required cases, delegation or isolation are unavailable, state what remains possible. Never silently replace a model or relax criteria.

**R5. Results and evidence.** Distinguish host observations, collaborator opinions and results verified by Wombat. Use the default `wombat-native` JSON result for status, stable identifiers, evidence references and `next` when present. Do not parse localized messages or treat suggestions as authorization. Answer in the user’s language. Omit internal commands and identifiers by default. Keep the revision and evidence links for [run review](2026-12-20-run-review.en.md). Suggest one next step only when the user needs to decide. Lead with critical regressions. Then report the target behavior, preserved behavior and cost. Give units for quantities and denominators for rates. With no reliable comparison, report observations only. Recommend keeping the original when gains are unclear. Unreported usage is unknown. Time saved by skipping required steps is not a gain.

**R6. Review and retest.** Trace a conclusion to a task, repetition, execution evidence and related edits. Support the reverse path. If evidence identifies only a file, do not infer a specific sentence. Bind comparisons to project, inputs, revisions, execution conditions and criteria. Keep the first result after a retest. Identify the original, first candidate and revised candidate. Show unmatched runs separately without calculating gains across them. Link to a snapshot only when requested and available. Without HTML, show available tasks, diffs and evidence in the conversation.

**R7. Adoption and undo.** Show the exact revision, affected files, unverified items and critical risks. Request application separately after explicit authorization. Recheck the current version, dependencies and applicable verification references before writing. Preserve later edits on conflict. Give the receipt on success. Check the receipt and obtain separate authorization for undo. Neither a snapshot nor a successful write establishes loading in a later session.

**R8. Activation and routing.** Test separately by host and version, distribution, entry count, language, visible metadata, Skill version and version of the interface used. Distinguish Plugin installation and activation where applicable, host discovery, entry loading, guide file reads, business calls and task results. Mark business calls as inapplicable for explanations that need only conversation. For each entry, count expected activations, conclusive observations, hits and routing errors. Report false triggers on negative cases separately. Mark missing evidence as unknown. A correct answer or successful CLI call cannot establish loading.

### Conversation example

This simulated result shows why a required behavior takes priority over the total score.

> Keep the original. The candidate passed 12/15 required checks, up from 11/15. But the Agent skipped type checks in 3 of 5 API changes.
>
> Complete command records for repetitions 1, 3 and 5 show no `pnpm typecheck`. The same revision changed “must run” to “as needed” in `AGENTS.md` and changed the test scope.
>
> Both edits occurred together. The evidence cannot establish which edit caused the omissions.

## Alternatives considered

A command manual makes users choose the workflow. One Skill reduces competition but can miss requests on hosts that show only names. Scenario Skills can signal specific uses but may repeat suggestions for one correction. Use a single entry as the baseline and compare both designs on identical tasks.

## Acceptance criteria

Use the same synthetic project for Chinese and English conversations. Check user input, operation scope, actual calls, evidence references and final answers for each scenario.

1. **First use and refusal (R1, R3).** Name Wombat in a fresh conversation without pasting a prompt. Complete the task with Native alone. Remove the Skill and have the user explicitly choose the standalone CLI for the same task. After a declined implicit suggestion, expect no repeated suggestion, history read or extra trial in that task.
2. **Repeated correction (R2, R5).** Supply three failed commands followed by recovery and one incomplete record. Do not report three omissions. If a new comparison shows tests ran in 2/5 versus 5/5 tasks, identify these as trial results.
3. **Proactive improvement (R2, R6).** A release candidate runs all five installation checks but reports success after one failure. Users can locate that evidence and reject the candidate or check accurate reporting in a retest.
4. **Effect verification (R2, R5, R6).** Reproduce the example. Compare the versions without prior diagnosis or candidate generation. Locate the three records without snapshot output. Claim no gain across runs after a model change.
5. **Skill improvement (R2, R6).** False triggers occur in 0/5 negative requests for the original, 2/5 for the first candidate and 0/5 for the revision. The revision corrects the regression and matches the original. Users can distinguish the comparisons. Removing load evidence gives an unknown result. Unassessed output quality remains unconfirmed.
6. **Retaining a practice (R2, R7).** After extracting the migration rule, test two unseen inputs. One removes an old option and one adds an optional parameter. Check migration steps and false warnings. Prevent automatic reuse of an unconfirmed new version. Leave the project unchanged.
7. **Execution limits (R3, R4, R7).** Cover preview only, missing authorization, interruption, no selected revision, an unavailable snapshot and files changed after review. Check for unauthorized calls, duplicate trials and overwritten edits. Use an unchanged revision to verify explicit application, receipt delivery and separate undo.
8. **Three entries (R1, R2, R8).** For each scenario, test explicit selection, a named conversational request and a request without the product name. This gives 15 positive cases. Continue after an implicit suggestion only with consent. Check entry loading evidence and the first guide file in each case. A named request completed without the Skill counts as task success only, never as a Skill hit. Selecting an entry without a goal in context must start no business operation. Routine fixes, isolated errors and copy edits are three negative cases that should not activate the Skill. Report results for hosts exposing only names and locations separately.
9. **On-demand reading and compatibility (R2, R4, R5, R8).** With the Skill loaded, ask “Use Wombat to verify these two instruction versions.” Load only `references/compare.md` and skip diagnosis. Query `wombat-native` for input requirements as needed. Check the conclusion against JSON evidence. Read `references/improve.md` only when the user requests a draft. For missing files or incompatible versions, continue only with independently verifiable work. Report gaps without repeating trials.
10. **Host collaboration (R1–R5, R8).** Start with “Only explain why you skipped the test just now.” Answer from visible records without CLI calls, history access or delegation. Then authorize a subagent to seek counterexamples. Check the assignment and evidence scope. If the user asks about the last five tasks, report no frequency without history permission.
11. **Compatibility and recovery (R1, R2, R4).** Keep the user CLI installed. Test a missing Native executable, an incompatible version and a missing capability separately. Verify that explanations from this turn remain possible. Stop the affected operation and keep existing evidence. No automatic CLI fallback, installation, upgrade or extra model call is permitted.
12. **Specialist guidance (R2, R5).** For the same revision and role, check that host handoff and independent execution use the same version of business instructions and validation rules. Change the user CLI language and help text. Verify that the conversation still retrieves the same evidence. Instructions embedded in a candidate cannot change the task or authorization.
13. **Entry count (R1, R2, R8).** Hold host version, model, language, project and permissions fixed. Repeat case 8 in fresh sessions for one Skill and for multiple scenario Skills. Compare hits, misses, false triggers, routing errors, duplicate suggestions and task completion by activation method. Include denominators and unknowns. Never trade repeated suggestions for hits. Keep one entry when evidence is insufficient.

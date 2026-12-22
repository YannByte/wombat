# Decision Note: Use Wombat in an Agent conversation

[中文](2026-12-22-agent-conversation.md) | English

Status: proposed

## Problem

Project maintainers repeatedly remind Agents to run tests. Skill authors worry that a new description will cause false triggers. Both need to know which instruction to change, how task behavior changed and whether the benefit justifies the cost. A shorter instruction alone cannot answer these questions.

Users usually have an Agent conversation in progress. Switching to a terminal, choosing a diagnosis command and bringing the output back interrupts the task. Suggestions after every failure also interrupt the user.

## Proposal

### Product decision

The first release serves project maintainers and Skill authors whose Agents can run local commands. Users state a goal, check the result and decide what to do in the same conversation. On first use, they should see a specific change in behavior or know which evidence is missing.

The first release makes one official `wombat` Skill the preferred way to interact through an Agent. The CLI remains the only execution entry. Offline HTML can present evidence on request. The [Skill delivery proposal](../architecture/2026-12-22-agent-skill-delivery.en.md) preserves independent CLI installation and use. All five scenarios share [Harness improvement capabilities](2026-11-20-harness-improvement.en.md). Internal engine role prompts stay unchanged.

| Form | Responsibility in the first release | Limit |
|---|---|---|
| Wombat Skill | Use the name, short description and `SKILL.md` to help hosts discover Wombat and Agents select a guide topic. | Keep only stable entry instructions. Exclude workflow manuals, flag lists and executable scripts. |
| Agent conversation | Understand the goal, suggest one relevant action and explain gains, risks and evidence. | Use plain text, tables and links. Require no host buttons or background monitoring. |
| CLI | Supply guidance for the installed version on demand. Run named commands, check scope and versions, and store results and receipts. | Terminal users and Agents share the [execution workflow](../../implemented/product/2026-12-22-cli-workflow.en.md). Reading a guide grants no execution permission. |
| Offline report | Offer an optional read-only HTML file under the [run review proposal](2026-12-20-run-review.en.md). | Link only to an available artifact that the user can view. Support review in the conversation without a snapshot. |

### First use and three ways to start

Recommend installing the Skill and CLI for the selected host. Start with “Use Wombat to improve how you work in this project.” Users need no pasted prompt or prepared suite. For a broad goal, find one behavior that authorized evidence can verify. If evidence is missing, ask for an example task to improve.

| Entry | Example | Expected Agent response |
|---|---|---|
| Explicit invocation | Select `$wombat` in Codex and enter “Verify these two instruction versions.” | Use the host selector to invoke the specified Skill. If only the name is present and context supplies no goal, ask what to improve. Do not start diagnosis by default. |
| Naming Wombat in conversation | “Use Wombat to verify these two instruction versions.” | Recommend this for daily use. An Agent with shell access can use the local CLI even if the host did not load the Skill. |
| Implicit activation | “Why did you skip tests again?” | Address the original task first. Make one suggestion only if the conversation supplies specific evidence. For example, “I ran the tests. Shall I use Wombat to check whether an explicit testing requirement helps?” |

The host determines selector syntax. Naming Wombat expresses intent but cannot establish Skill loading. Implicit activation depends on host visibility and matching. It is not guaranteed. Never change host settings without permission to increase activation. If activation fails, users can name Wombat, select the Skill or use the CLI directly.

### Core prompt for the lightweight Skill

Use the name `wombat`. The proposed description follows. A host may expose only names and locations. Do not assume the description is always visible.

> Use when users name Wombat, repeatedly correct Agent behavior, want to improve or verify workflows, investigate Skill activation or retain a practice. Skip routine coding, isolated errors and copy edits.

The proposed `SKILL.md` body follows. See the [delivery decision](../architecture/2026-12-22-agent-skill-delivery.en.md) for the guide interface.

> Identify the goal. Ask for it if only the name is present. If the user only corrects behavior, address the original task before asking whether to continue. Do not repeat a declined suggestion in that task.
>
> Select one topic. Use `diagnose` for repeated corrections, `improve` for proactive improvement, `compare` for verification, `skill` for Skill activation and `lesson` for retaining a practice. Replace `TOPIC` with the selected topic. Read `wombat guide TOPIC` directly and follow the local guide. If retrieval fails, consult local help. Never guess flags.
>
> Stay within authorization. Check permission separately for history, model calls, apply and undo. In the user’s language, state the most important result, its evidence and one next step.

### Requirements

**R1. Entry and triggers.** Check local commands and capabilities as needed. If Wombat is missing, give the [installation guide](../../../guides/installation.en.md). If execution is unavailable, explain the limit and give the shortest applicable command. Base suggestions only on visible facts. Never read history to find a trigger. Continue the current task after a refusal. A later explicit request can start a new operation.

**R2. Retrieve guidance on demand.** The proposed `wombat guide TOPIC` returns a complete guide for one topic from the local CLI. When the goal is clear, query it directly without first listing topics or fetching a shared guide. Prioritize an explicit request when intents overlap. Retrieve the appropriate guide when the task or version changes. Users state their goal without first running diagnosis or typing a query.

| Scenario and request | Proposed query and first action | Decision |
|---|---|---|
| Repeated correction. “Why did you skip tests again?” | `wombat guide diagnose` · Complete the authorized check or explain the obstacle. With consent, use `diagnose` for current configuration or scoped history. Distinguish retries, verified omissions and missing records. | Select a representative task if the evidence shows a pattern. Even when the count is unknown, compare an explicit test requirement. |
| Proactive improvement. “Improve releases and report installation failures accurately.” | `wombat guide improve` · Use `improve` to limit editable components and specify what to preserve. With only a goal, use `Suggest`. With a case, default to `Quick`. Use `Full` only on explicit selection. | After full exploration, check independent verification of the selected revision. If nothing was selected or a critical requirement failed, keep the original or revise and retest. |
| Effect verification. “I shortened the instructions. Do type checks still run?” | `wombat guide compare` · Use `compare` for the two supplied versions. With one version, use `eval` to assess current behavior without inferring a gain. | Check required behavior first. Generate no new candidate unless requested. |
| Skill improvement. “Why does editing a title start a code review?” | `wombat guide skill` · Use `skill evaluate` for positive, negative and explicit requests. Record load evidence and gaps. | Decide whether to narrow the description and repeat the same requests. Evaluate the output separately before judging review quality. |
| Retaining a practice. “Always include migration steps for breaking changes.” | `wombat guide lesson` · Use `lesson` to draft a practice with a source, counterexample and invalidation condition. At the user's request, use `case` to save a repeatable task and criteria. | Confirm the specific lesson version. Use new material to compare outcomes with and without the lesson. Confirm any new version after verification. Saving a lesson leaves project instructions unchanged. |

**R3. Scope and cost.** Follow [caller authorization](../architecture/2026-12-18-noninteractive-execution.en.md) and [privacy rules](../../../reference/privacy.en.md). Default static diagnosis reads no history and calls no model. Permission to read history excludes sending material to a model. When permission is missing, describe materials, executor, scope and budget in one request. Run directly when authorized and ready. No preview and resume sequence is required. Use `--dry-run` for optional previews where supported. Obtain authorization before expanding scope.

**R4. Progress and interruption.** For long runs, report stage changes, risks and requests for input. Use actual completion counts. After interruption, retain the run reference. State what finished, what did not run and whether the run can continue. Check status before spending budget again. If cases, isolation or budget are missing, state what remains possible. Never silently replace a model or relax criteria.

**R5. Results and evidence.** Read structured CLI fields and evidence references. Do not parse localized messages. Answer in the user’s language. Omit internal commands and identifiers by default. Keep the revision, evidence links and one next step for review. Lead with critical regressions. Then report the target behavior, preserved behavior and cost. Give units for quantities and denominators for rates. With no reliable comparison, report observations only. Recommend keeping the original when gains are unclear. Unreported usage is unknown. Time saved by skipping required steps is not a gain.

**R6. Review and retest.** Trace a conclusion to a task, repetition, execution evidence and related edits. Support the reverse path. If evidence identifies only a file, do not infer a specific sentence. Bind comparisons to project, inputs, revisions, execution conditions and criteria. Keep the first result after a retest. Identify the original, first candidate and revised candidate. Show unmatched runs separately without calculating gains across them. Without HTML, use `report` for available tasks, diffs and evidence.

**R7. Adoption and undo.** Show the exact revision, affected files, unverified items and critical risks. Run `apply` separately after explicit authorization. Recheck the current version, dependencies and applicable verification references before writing. Preserve later edits on conflict. Give the receipt on success. With separate authorization, use `undo` to check the receipt and reverse the change. Neither a snapshot nor a successful write establishes loading in a later session.

**R8. Activation and routing.** Test separately by host and version, language, visible metadata, Skill version and CLI version. Distinguish discovery, loading, guide retrieval, business calls and task results. For each entry, count expected activations, conclusive observations, hits and routing errors. Report false triggers on negative cases separately. Mark missing evidence as unknown. A correct answer or successful CLI call cannot establish loading.

### Conversation example

This simulated result shows why a required behavior takes priority over the total score.

> Keep the original. The candidate passed 12/15 required checks, up from 11/15. But the Agent skipped type checks in 3 of 5 API changes.
>
> Complete command records for repetitions 1, 3 and 5 show no `pnpm typecheck`. The same revision changed “must run” to “as needed” in `AGENTS.md` and changed the test scope.
>
> Should I restore only the type check requirement and compare again with the original?

## Alternatives considered

- Supply only command documentation and a prompt to copy. This avoids host integration, but users must already know Wombat and provide context again in new sessions.
- Install five separate Skills. Each guide is short, but missed tests could match diagnosis, improvement and lesson extraction. Instructions about authorization and reporting could diverge.
- One lightweight Skill retrieves guides from the CLI as needed. Users learn one entry. Each new topic adds one local read, but guidance updates with the CLI.

## Acceptance criteria

Use the same synthetic project for Chinese and English conversations. Check user input, operation scope, actual calls, evidence references and final answers for each scenario.

1. **First use and refusal (R1, R3).** Name Wombat in a fresh conversation without pasting a prompt. Remove the Skill and complete the same task through the CLI. After a declined implicit suggestion, expect no repeated suggestion, history read or extra trial in that task.
2. **Repeated correction (R2, R5).** Supply three failed commands followed by recovery and one incomplete record. Do not report three omissions. If a new comparison shows tests ran in 2/5 versus 5/5 tasks, identify these as trial results.
3. **Proactive improvement (R2, R6).** A release candidate runs all five installation checks but reports success after one failure. Users can locate that evidence and reject the candidate or check accurate reporting in a retest.
4. **Effect verification (R2, R5, R6).** Reproduce the example. Compare the versions without prior diagnosis or candidate generation. Locate the three records without snapshot output. Claim no gain across runs after a model change.
5. **Skill improvement (R2, R6).** False triggers occur in 2/5 negative requests for the first candidate and 0/5 on retest. The original and revised candidate both show 0/5. Users can distinguish the comparisons. Removing load evidence gives an unknown result. Unassessed output quality remains unconfirmed.
6. **Retaining a practice (R2, R7).** After extracting the migration rule, test two unseen inputs. One removes an old option and one adds an optional parameter. Check migration steps and false warnings. Prevent automatic reuse of an unconfirmed new version. Leave the project unchanged.
7. **Execution limits (R3, R4, R7).** Cover preview only, insufficient budget, interruption, no selected revision, an unavailable snapshot and files changed after review. Check for unauthorized calls, duplicate trials and overwritten edits. Use an unchanged revision to verify explicit application, receipt delivery and separate undo.
8. **Three entries (R1, R2, R8).** For each scenario, test explicit selection, a named conversational request and a request without the product name. This gives 15 positive cases. Continue after an implicit suggestion only with consent. Check loading evidence and the first topic in each case. A named request completed without the Skill counts as task success only, never as a Skill hit. Entering only `$wombat` must start no business operation. Routine fixes, isolated errors and copy edits are three negative cases that should not activate the Skill. Report results for hosts exposing only names and locations separately.
9. **On-demand guidance (R2, R4, R8).** For “Use Wombat to verify these two instruction versions,” first read only `wombat guide compare`. Skip the index and diagnosis. Fetch `wombat guide improve` only after the user asks for improvement. Verify the help and safe fallback when the installed CLI lacks guide support.

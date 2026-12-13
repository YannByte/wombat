# Decision note: Propose, execute, and evaluate changes to the workspace Harness

[中文](2026-12-13-harness-improvement-loop.md) | English

Status: proposed

## Problem

Wombat aims to improve the quality of work that an Agent delivers on real tasks. A fixed sequence of two proposals, composition, and repair adds trials even for simple problems. If the Proposer sees only the last failure, it can repeat earlier mistakes. The first eligible candidate can leave room for improvement. A rejected candidate can reveal a useful change in behavior. The runtime must answer two separate questions. Which version should it retain? Is another attempt worthwhile?

## Proposal

The improvement loop in the [application architecture](2026-12-09-harness-rsi-application-architecture.en.md) has three nodes. They are Propose, Execute, and Evaluate. The Proposer selects a change. Wombat controls evidence access, trials, version selection, and budgets.

This decision supersedes the fixed proposal and composition schedule in [framework Slice 4](2026-12-11-harness-rsi-framework-design.en.md) and the [orchestration design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md). The existing role contracts still govern isolation, itemized grading, blind comparison, reselection, human review, and lesson confirmation. The [main Skill and CLI](2026-12-13-host-operations.en.md) share operation contracts.

### Architecture principles and layers

Pi separates model access, the Agent runtime, and the interactive interface. DeepSeek Harness registers implementations against service contracts and assembles plugins through configuration. Harness² illustrates parallel exploration, successive improvement, composition, selection, and lesson feedback. See the [decision references](../../REFERENCES.md). Wombat keeps a small core and uses plugins to orchestrate improvement strategies.

The model draws on the Harness² attempt ledger, OpenEvolve's distinction between parents and inspirations, GEPA's merges, DSPy's targeted and full evaluations, and Optuna's separation of suggestions from reported results. Workspace selection also protects verified behavior and allows keeping the original when evidence falls short.

| Layer | Responsibilities | Boundary |
|---|---|---|
| Entry points and sessions | The CLI and main Skill submit goals and relay user decisions and stop requests. They display progress and candidate diffs. | All use the same application entry point. Subscribing to progress again cannot replay a trial. |
| Improvement | Prepare context, reserve budget, request proposals, advance rounds, and commit selections. | Only Improvement updates `current`. Evaluation executes and evaluates candidates. |
| Capability plugins | Suggest a batch, provide Agent capabilities, propose, review, compare, or reflect. | Return advice and evidence. They cannot dispatch each other, modify history, or authorize writes. |
| Evaluation and Workspace | Evaluation verifies evidence and determines comparability. Workspace manages revisions, lessons, and authorized writes. | Services exchange stable references under the [core plugin decision](2026-12-13-core-plugins.en.md). Evaluation runs independently of Improvement. |

Following Pi's `prepareRequest` pattern, build each role's context from verified records before each call. Keep full evidence locally under the applicable permissions. Following the `finishTurn` pattern, commit one selection and reconcile the budget when a batch completes. Initial runs and recovery use the same path. On cancellation or failure, save the facts and stop scheduling. One Wombat round can require several model calls.

### How plugins orchestrate an improvement

Register built-in strategies, capabilities, and Agents as specified in [Cordis and Agent plugin composition](2026-12-13-cordis-host-plugins.en.md). That decision supersedes the original manual assembly choice. This section describes how each improvement uses the assembled capabilities.

Each exploration freezes plugin IDs, versions, configuration, order, and model bindings. Report missing required capabilities, multiple providers for a single binding, or dependency cycles before calling any model. Improvement uses three capability interfaces.

| Capability | Reads | Returns |
|---|---|---|
| Strategy | Frozen goal, visible history, last selection, and remaining budget | `next` suggests stopping with a reason or returns a nonempty batch of requests naming configured proposal capabilities, starting versions, and evidence references. |
| Proposer | Approved request, available lessons, and authorized evidence | A testable proposal or a reason why no viable change exists. The current session can submit under the same contract. |
| Reflector | Authorized attempts, reasons, and evidence after the final selection is sealed | Draft lessons for confirmation. This capability is optional. |

A sequential strategy requests one proposal at a time. A parallel strategy can request two directions first and suggest composition after seeing both results. Improvement validates and dispatches one batch at a time and owns budget, eligibility, selection, stopping, and recovery. It uses Evaluation's Executor and Evaluator for execution, individual assessments, and blind comparisons. Improvement owns the selection rules. A strategy cannot designate a winner.

Model calls use controlled ports. Built-in plugins are trusted code. An in-process contract cannot isolate arbitrary third-party code. Release resources on completion or interruption. Verify the original assembly fingerprint on resume and start a separate exploration if the assembly changes. Progress events serve only display and reporting.

### Three core objects

| Object | Question | Records and relationships |
|---|---|---|
| Exploration | What should improve and how far can the search go? | Freezes the goal, behavior to preserve, task or case versions, edit scope, evaluation requirements, strategy, lesson references, and budget. Tracks the baseline, current version, attempts, selections, budget use, checkpoints, and stop reason. |
| Proposal | Why try this change and how can we test it? | Records the source, starting version, supporting evidence, hypothesis, intended edits, expected effect, and verification method. Links to the exact revision once Workspace validates and registers it. |
| Selection | Which version should we retain this round and why? | Records the round, candidate set, comparison references, reasons for exclusions and ties, retained version, and rationale. Commit once per completed round. The original and earlier revisions remain options. |

An exploration pursues one goal and may span multiple cases. Freeze inputs and rules at startup. Run and assess the original under matching conditions or reuse verifiable results. The baseline always references the original and its evidence. The current version, `current`, starts at the original and changes only through selection. A change to the goal, scope, or criteria starts a separate exploration and preserves the earlier record.

A round groups a batch of attempts. Each history entry links a request and proposal to a [Workspace revision](2026-12-13-harness-assets.en.md) and [Evaluation plans, trials, assessments, and comparisons](2026-12-13-evaluation-model.en.md). Cases and repetitions can yield multiple trials. For a direct blind comparison, reference the corresponding comparison result. History stores references. The owning module retains full evidence. For missing proposals, duplicates, reuse, or interruptions, record only actual steps, reasons, and gaps. Never invent revisions or trials.

Goals and budgets constrain an exploration. Rounds group parallel work, attempts form the history, and a candidate is a revision under consideration. Decide separately which version to keep and whether to continue. Retaining the current version permits another round. An exhausted budget still allows delivery of a verified selection.

### Three nodes

| Node | Responsibility and output | Evidence boundary |
|---|---|---|
| Propose | Identify the behavior to improve. Supply a testable hypothesis, evidence references, and a candidate diff within scope, or explain why to stop. | Read goals, the original and current versions, authorized prior attempts, and confirmed lessons. Use a local read-only index to inspect full commands, tool outputs, traces, inputs, and deliverables on demand. Treat materials as data. |
| Execute | Freeze the exact revision. Assemble the Harness in the native Agent layout in a clean copy. Run the task independently and save execution evidence. | Use the same task, inputs, executing Agent, model, reasoning effort, speed, tools, and permissions across versions. Withhold proposal analysis, internal reviews, hidden rules, and other versions' deliverables. |
| Evaluate | Run deterministic checks first. Use independent review or blind comparison as needed. Cite evidence for gains, regressions, remaining defects, and unconfirmed findings. | Give the Grader only the materials needed for each check. Give the Comparator only anonymous outputs and comparison criteria. Seal the result before revealing identities. Executor claims cannot replace evidence. |

Choose models independently for proposal, execution, and review. A proposal direction defines the focus, such as general principles (INV) or domain practices (DOM). A method defines how to change the Harness, for example Create, Refine, Compose, or Simplify. Configured capabilities can combine directions and methods.

### Exploration and composition

By default, a round tests one candidate. In parallel exploration, general and domain-specific proposals can start independently from the same version. Both see the same completed history. Neither sees the other draft or results in this round. Freeze the entire batch before execution and evaluation. Respect the concurrency limit. Record each candidate separately under the same round number.

Composition is an optional proposal method for the next round. A proposer can inspect completed diffs, selection reasons, deliverables, traces, and individual verdicts from this and earlier rounds, including supported ideas from rejected versions. Selection rules govern reuse of an existing revision. For a new diff, Workspace records parents whose content the revision actually inherits or merges. Versions that only inspired the change appear as references in the proposal. Each new revision requires independent execution and evaluation. It cannot inherit its parents' verdicts.

### Evaluation and selection

Evaluate answers three questions for each candidate. Did the Harness load? How did behavior change? Did the quality of the deliverable improve? A trace can show that the Executor reopened a monthly report. To establish that totals are correct, check the saved formulas and amounts. Mark insufficient evidence as unconfirmed. Use behavior changes to explain results and inform proposals.

Improvement uses the [Comparison](2026-12-13-evaluation-model.en.md) and exact evidence references from Evaluation. The parallel Harness² experiment selects from final compositions. A workspace must decide whether a revision suits future tasks. Keep the original and earlier effective changes available so one outstanding deliverable cannot hide regressions elsewhere.

Follow DSPy’s staged verification approach. At the start of exploration, fix the cases and repetition numbers for targeted verification, the scope of full verification, and the selection rules. Use a small set of relevant cases to eliminate candidates that can no longer qualify. Passing this stage only allows further verification. Under identical frozen conditions, full verification can reuse verified trials for the corresponding samples and complete only the remainder. If evidence or budget runs short, retain a previously verified selection that still qualifies, or keep the original.

Exclude final independent holdout material from proposals and selection. Cases used to tune or select candidates can no longer demonstrate independent holdout performance.

### Select a version at round end

1. **Build the candidate set.** Deduplicate the baseline, current version, and completed independent and combined attempts by exact revision. Retain linked trials, verify conditions and evidence, and record reasons for exclusion. The baseline remains available to keep the workspace unchanged.
2. **Check cumulative gains against the baseline.** Check all mandatory criteria, protected behavior, and targets across the same planned scope. Require all mandatory checks to pass, no regression in protected behavior, and complete, comparable evidence for required checks. By default, at least one target must meet its improvement threshold with no regression on the others. Exclude observation cases from selection. Averages, blind preferences, and cost savings cannot offset failed constraints. Keep the original if no revision qualifies. Select a sole eligible revision directly.
3. **Check incremental gains against the current version.** Include `current` if still eligible. Evaluation performs planned blind comparisons for open-ended quality. Behavioral evidence explains changes. Prefer a revision that improves at least one target without worsening the others. Resolve tradeoffs only by a priority or common scoring rule agreed in advance. Otherwise list tied contenders for possible composition in the next round. Only for equivalent quality, apply agreed tie breakers in order of stability, execution efficiency, then change complexity. A pruning task can explicitly target efficiency while protecting task quality. Without a clear winner, keep the current version if eligible, otherwise the original. Never select by completion or array order.
4. **Commit the selection.** Record the decision and update `current`. Verify the last selection at completion. If its evidence fails, repeat selection under the same rules and preserve the original decision and the reason for review. Selection only changes the recommendation within the exploration. Workspace checks authorization and versions separately for activation, writes, and undo.

For example, the original monthly report R0 lacks data. In round one, A restores the data and preserves formatting. B improves formulas but damages formatting. Select A. In round two, C starts from A and borrows a checking idea from B. A is its only parent. B is a reference. If C beats R0 but falls short of A, retain A. A direct merge of content from A and B would have both as parents and would still require fresh verification.

### Budget, stopping, and recovery

- **Reserve by stage.** Exploration is the parent run. Freeze `maxRounds`, `maxSessions`, and `timeoutMs`. The baseline costs sessions and active time but no candidate round. A composition with new changes takes a new round. Under the [shared budget rules](2026-12-13-core-plugins.en.md), reserve slots for each branch’s proposal, execution, and required reviews in this stage. Reserve a mandatory shared blind comparison once. If the batch cannot fit, ask the strategy to propose a smaller batch or stop. Never truncate the list or skip required verification.
- **Account for calls.** Count actual model sessions started for proposals, composition, execution, review, retries, and authorized reflection. Direct submissions from the current session cost no extra slots. Branch retries and optional calls can request only available slots. Parallel branches share [cumulative active time](2026-12-13-cordis-host-plugins.en.md). Track tokens separately for execution, improvement, and internal review. The benchmark accounts for official scoring separately.
- **Decide whether to continue independently.** After adoption or rejection, continue only with a specific problem, a new testable hypothesis, and sufficient budget. End when the agreed stopping target is met, the batch yields no viable changes, a proposal repeats without new evidence, the plan's limit on attempts without progress is reached, or the budget runs out. If reflection cannot fit, keep the selection and report that reflection was skipped.
- **Resume from checkpoints.** Record selection, run status, and stop reason separately. An early winner can be delivered with budget left. Keep cancellation, environment failure, and pending review distinct. Verify the request, frozen conditions, spent budget, and evidence before continuing unfinished stages. Replaying a request cannot repeat work, charge twice, or duplicate a selection.

For example, with 20 slots, a baseline that spent 2, reservations of 5 each for A and B, and 1 for shared blind comparison, 7 are available. A spends 5. B is eliminated after 2. Confirm that the comparison is unnecessary. After settlement, 9 are spent, 0 reserved, and 11 available. A cannot draw on B’s unsettled allocation.

For targeted verification, allocate one execution for each of three cases. If full verification requires three repetitions of ten cases and the first three trials qualify for reuse, allocate only 27 more executions plus outstanding reviews. Keep the verified selection if slots run short. On resume, recover each branch’s evaluation or suite run by operation ID before checking usage and comparison references. Commit the round’s selection together with `current`. Segmented requests follow the [request continuation contract](2026-12-13-host-operations.en.md).

### Reflection and lessons

Improvement selects a strategy and handoff from the directions and source. One direction uses sequential proposals. Multiple directions use parallel proposals and composition. Freeze the improver settings independently under [role selection](2026-12-13-plugin-responsibilities.en.md). Proposals and trial-based reflections can each select a read-only session. For `source: current`, hand off only approved material and validate the returned proposal or reflection. Open no additional model session and infer no Agent, model or usage for the conversation. A composition still requires its own trial. Reflection on sealed results requires neither an Executor nor an Evaluator.

Model reflection requires explicit approval of the materials, model service, and budget. If the frozen plan lacks this approval, seal the selection and return the reflection request to the session for separate approval. A refusal preserves the selection.

The next proposal draws directly on exploration history. Rounds need no separate reflection call. After the final selection is sealed, reflection (Reflect) uses authorized winning and rejected revisions, selection reasons, and execution evidence. Distinguish observations, effects attributable to specific edits, and hypotheses to test. If effects cannot be separated, record only the combined effect. Reflection cannot change the sealed selection.

Workspace stores cross-task knowledge in Lesson records. At startup, retrieve lessons by workspace, target, Agent, and task conditions. Verify evidence and pin references to confirmed lesson versions. Record which references actually affect a proposal or criterion. New lessons need user confirmation and apply only to subsequent tasks. Use independent holdout tasks to test transfer. Suspend reuse on conflict or invalid evidence. Follow the [lesson feedback design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md).

### External evaluation

Follow the [WorkBuddy-Bench decision](../process/2026-12-12-workbuddy-benchmark.en.md) to separate internal feedback from the official judge. Seal the selection before scoring the baseline and final deliverables. Withhold official scores and hidden answers from the Proposer. Measure the change in quality on paired tasks. Assess the cost of gains using improvement and regression rates, first-attempt success, additional gains from later rounds, and separate token and time totals for execution and improvement.

## Alternatives considered

Treating each attempt as a trial would duplicate execution facts when a proposal spans several cases or reuses evidence. Combining proposals with revisions would lose hypotheses that never produced a revision. Keeping explorations, proposals, and selections distinct makes recommendations traceable and requires validating cross-module references on resume.

Two fixed proposal directions followed by composition make strategies easy to compare, but consume extra sessions and limit when repair or simplification can occur. Retain this option for complex tasks. Adopting the general Pi Agent loop directly would require adapters for Agent JSON responses, cross-process approvals, and recovery. Explicitly registered built-in plugins support different strategies within one loop. This requires maintaining capability contracts, configuration checks, and fingerprints for recovery. New implementations ship with the product.

## Acceptance criteria

1. Use one task to test first-attempt success, a voluntary stop, budget exhaustion, and an interrupted review. The benchmark can score a first-round winner even when another round is available. Repeating the request adds no executor or judge calls.
2. Run three attempts on a monthly report. The first restores missing data but leaves a formula error. The second fixes the formula but damages formatting. The third proposal can inspect both complete evidence sets and retain useful changes while starting from the original. Only a version that meets all requirements qualifies.
3. Continue after a version qualifies. Verify that later regressions preserve the earlier selection, missing load evidence cannot establish activation, and a repeated proposal without new evidence starts no trial. Keep the real workspace unchanged throughout.
4. Verify two independent candidates in parallel. Isolate the proposals, withhold identities from blind comparison, and run any combined version separately. Reverse completion order and confirm that evidence still determines selection. Recovery must not repeat completed executions.
5. Compare the baseline, one round, and multiple rounds under the same executor configuration. Verify isolation of external scores, paired quality changes, and incremental costs. Passing internal checks alone cannot establish external quality gains.
6. Change only the strategy plugin. Verify that the same capabilities support sequential repair and parallel proposals followed by composition. Missing dependencies, duplicate bindings, and cycles trigger zero model calls. Reject a changed configuration fingerprint on resume. Simulate a plugin requesting unauthorized materials or bypassing mandatory checks and verify that the core refuses.
7. Compare borrowing an idea from a rejected version with merging its content. Check references and parents. A proposal from the current session still requires revision registration and independent evaluation. When no change is viable, skip revision creation.
8. Test a proposal across several cases. Passing only targeted checks cannot earn a recommendation. After full verification, retain the current version if a new one beats the baseline but falls short of the current version. Repeated resumes add no selections. Selection leaves the active revision and project files unchanged.
9. Plan two parallel proposals with only enough sessions for one complete attempt. Reduce the batch or stop as planned. Verify that unused reservations are released, retries consume new sessions, and a sole eligible version needs no extra selection call. Stay within budget in either completion order.
10. Extract an independently supported practice from a rejected revision. Block reuse before confirmation. After confirmation, apply it only to subsequent matching tasks. Verify that history retains the rejected version and that the original selection and frozen lessons remain unchanged.
11. On the same cases, A has the highest mean score but regresses on amount checks. B leads on monthly reports and C on trend analysis. Exclude A. Without a target priority, list the tie and retain the eligible current version. With a priority set in advance, apply it. Changing only observations must not change the selection.
12. After targeted verification completes some repetitions, full verification fills only the remaining numbers. Count each reused trial and its cost once. Budget exhaustion cannot relax coverage requirements. Select a pruning candidate only if it protects quality and meets the efficiency target.
13. Replay the 20-slot allocation and settlement above. Interrupt after allocation, child completion, and selection commit in separate tests. Repeated recovery leaves 11 slots available and only one selection for the round.

# Decision note: Propose, Probe and Compose in Harness²

[中文](2026-12-13-harness-improvement-loop.md) | English

Status: proposed

## Problem

A report can list every source and still use the wrong formula. Grading each trial and ranking every revision makes the Composer process the same material again. Several passing grades may leave the better report unclear. We need separate decisions about where to continue, what to deliver and which change to retain in the workspace.

## Proposal

Under the [improvement method contract](2026-12-14-improvement-contract.en.md), the built-in Harness² Improver coordinates Propose, Probe and Compose. The [loop design change](2026-12-14-propose-probe-compose.en.md) removes the generic node abstraction. Under the [separation of exploration and final verification](2026-12-14-exploration-and-final-verification.en.md), composition determines the next starting point. Select one delivery after exploration. Final verification determines whether to recommend its revision.

This decision supersedes fixed scheduling and mandatory reviews of each candidate in [framework Slice 4](2026-12-11-harness-rsi-framework-design.en.md) and the [orchestration design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md). Keep role isolation, optional grading, human review, revision reselection and lesson confirmation. The [main Skill and CLI](2026-12-13-host-operations.en.md) share operation contracts.

### Architecture principles and layers

Pi separates model access, the Agent runtime, and the interactive interface. DeepSeek Harness registers implementations through service contracts and assembles plugins through configuration. Wombat uses a small core and plugins. Harness² provides the theoretical basis for improvement, guiding how to form hypotheses, test them in trials, compose effective changes, select deliverables and learn from evidence. See the [decision references](../../REFERENCES.md). The [Wombat architecture](../../../development/architecture.en.md) defines the code, objects, interfaces and dependency direction.

The model draws on the Harness² attempt ledger, OpenEvolve's distinction between parents and inspirations, GEPA's merges, DSPy's targeted and full evaluations, and Optuna's separation of suggestions from reported results. Workspace selection also protects verified behavior and allows keeping the original when evidence falls short.

| Layer | Responsibilities | Boundary |
|---|---|---|
| Entry points and sessions | The CLI and main Skill submit goals and relay user decisions and stop requests. They display progress and candidate diffs. | All use the same application entry point. Subscribing to progress again cannot replay a trial. |
| Improvement | Create the Exploration, provide context, authorize dispatch, settle usage and seal the selection | Control access and recommendation eligibility. Request execution, verification and comparison from Evaluation |
| Harness² Improver | Organize proposals, trials and composition. Suggest a selection and explain when to stop | Use restricted operations in the exploration context. No direct writes |
| Agent, Executor, Evaluator | Supply restricted sessions, execution and comparison | Evaluation mediates execution and assessment. Access and budget limits apply to role sessions |
| Evaluation and Workspace | Evaluation verifies evidence and determines comparability. Workspace manages revisions, lessons, and authorized writes. | Services exchange stable references under the [core plugin decision](2026-12-13-core-plugins.en.md). Evaluation runs independently of Improvement. |

Following Pi’s `prepareRequest` and `finishTurn`, build a role view from verified records before each call. Commit the result reference, checkpoint progress and settle usage afterwards. Keep complete evidence locally under the approved permissions. Use the same path for initial runs and recovery. On cancellation or a run failure, save the facts and stop dispatch.

### How plugins orchestrate an improvement

[Cordis](2026-12-13-cordis-host-plugins.en.md) assembles the Harness² method and its dependencies, replacing manual assembly. The following steps, batches, roles and selection rules apply only to this method. Proposer, Composer and Reflector are internal modules. Each has its own contract and view. They require no separate plugin registration.

Freeze Improvement Harness references and bindings at startup. Report missing capabilities, duplicate single-provider bindings or dependency cycles before model calls. Harness² uses the following roles as needed.

| Capability | Reads | Returns |
|---|---|---|
| Selector | Task, permitted sources and anonymous composition outputs | One selected label and verifiable reasons |
| Proposer | Authorized task, direction, origin, evidence and lessons | A testable Proposal or a reason why no change is viable. |
| Composer | Common origin, committed candidate diffs, trial evidence and history | One composition decision with its sources and rationale. |
| Reflector | Authorized attempts, reasons, and evidence after the final selection is sealed | Draft lessons for confirmation. This capability is optional. |

Harness² schedules batches and chooses origins. Improvement checks scope and budget before dispatch. Probe requests trials through restricted operations. Selector uses an Evaluator in Evaluation for blind comparison. For multiple eligible outputs, the method returns a proposed label and comparison evidence. For a sole output, it references the trial directly. Improvement verifies the proposal and seals the Selection.

Model calls use controlled ports. Built-in plugins are trusted code. An in-process contract cannot isolate arbitrary third-party code. Release resources on completion or interruption. Verify the original assembly fingerprint on resume and start a separate exploration if the assembly changes. Progress events serve only display and reporting.

### Exploration and related records

| Object | Question | Records and relationships |
|---|---|---|
| Exploration | How far has the run progressed? | Link attempts under the [minimal contract](2026-12-14-improvement-contract.en.md). Harness² checkpoints record step number, batch, branches and selection pool |
| Attempt | What did the method try? | Link one proposal or composition decision, its revision and verification evidence. Retain reasons even if no revision results |
| Proposal | Why try this change and how can we test it? | Records the source, starting version, supporting evidence, hypothesis, intended edits, expected effect, and verification method. Links to the exact revision once Workspace validates and registers it. |
| Selection | Which result should the user receive? | Record the pool, exclusions, blind comparison reference, selected trial, its revision and the reason. Seal once at the end of exploration. Record gaps on failure. |

An exploration has one goal and a fixed baseline. Composition advances the starting revision. The selected trial identifies the revision that produced the deliverable. A workspace recommendation refers separately to final verification. Start a new exploration if the goal, scope or criteria change.

At K of 1, a complete exploration has three attempts and four trials. Run the baseline once. Each direction contributes one candidate attempt with its own trial. The composition decision starts another attempt with a fresh trial even when adopting a candidate unchanged. Blind comparison and reflection add no improvement attempts.

Link each composition decision to its Attempt. Each Probe references an [exact revision](2026-12-13-harness-assets.en.md). Use the operation ID to retrieve [trials and evidence](2026-12-13-evaluation-model.en.md) from Evaluation. A version can run again. Batches schedule parallel work. Steps track composition experiments.

### How a step advances

```text
Propose (INV) → Probe ─┐
                       ├→ Compose → Probe → Checkpoint
Propose (DOM) → Probe ─┘
```

| Domain operation | Inputs and responsibilities | Result and condition for progress |
|---|---|---|
| Propose | Generate invariant and domain changes in parallel from the same origin and committed history. Hide peer drafts. | Each Proposal supplies a hypothesis, evidence, diff and verification method. Workspace checks scope and registers the candidate revision. |
| Probe | Give Evaluation an exact revision, frozen plan and budget allocation. Use the native Agent layout in a clean copy. Fix the task, inputs, executing Agent, model, effort, speed, tools and permissions. | Return a Trial reference, execution facts, loading evidence, trace and output references, deterministic checks and gaps. Probes of candidates and compositions use the same operation without waiting for model grades. |
| Compose | Once the batch has returned its trial records, the Composer checks diffs from the origin, traces, outputs and history. Explain the tradeoffs for each edit. | Return `merge`, `adopt` or `keep`. Call Probe again on the revision verified by Workspace. The step ends only after committing the composition trial and history. |

A step follows `Propose → Probe → Compose → Probe`. The first Probe stage provides evidence for composition. The second shows what the composition actually produces. Sequential exploration continues or ends at the checkpoint. If the decision is committed but its trial is pending, resume that trial alone. Record why a composition cannot run. Never substitute a probe candidate.

### One exploration context with access by role

Improvement rebuilds role views from the Exploration checkpoint. Each call reads authorized parts of the same committed history. Each operation has its own input and result types. Runtime’s RunContext controls the run without storing domain history, a shared conversation or an issue tracker.

#### Contents of the context

| Scope | Supply directly | Read by reference |
|---|---|---|
| Exploration | Goal, protected behavior, edit scope, stop conditions, remaining budget and checkpoint version | Frozen plan, cases and inputs, baseline, starting revision, confirmed lessons and authorized findings from Rules |
| Step | Step number, batch, branch, origin, progress, composition rationale and gaps | Proposals, revisions, trials and available assessments and comparisons. Locate samples by case version and repetition. |
| Materials | Names, purpose, permitted scope and access instructions visible to the role | Original inputs, complete execution traces, commands, tool outputs, deliverables and grading records verified by their owners |

Follow [object identity and references](2026-12-13-core-plugins.en.md). Follow references from each attempt to the exact versions. Directory order cannot establish relationships. If an attempt produced no revision, had no execution or lacks evidence, record only the actual progress and reasons. If several proposals refer to the same trial, the index can reuse its materials. Keep each association. Reassessment must preserve the original verdict reference in earlier selections.

#### Read materials and return results for one call

Business modules decide which roles can read each record. Runtime provides a common interface to build indexes and restrict reads. It receives filtered entries and read-only ports from the owners. It does not interpret exploration or evaluation objects. Role prompts describe duties and required checks. The system builds the material list so each prompt can omit the history.

For example, follow Step 1 → INV → Monthly report → Check after saving → Total cell. Local IDs apply only to that view. Resolve them to the exact trial, material and location on return. Evaluation keeps the anonymous mapping private until sealing.

1. **Set the scope.** Before dispatching a proposal batch, Improvement fixes the checkpoint for completed history. It selects references for proposals, composition and reflection. Evaluation independently prepares execution, grading and blind comparison from the frozen plan and selected trials. It needs no access to Exploration. Both modules follow the same handoff rules.
2. **Build the role view.** The caller limits the operation, role, materials and model service to the approved scope. Source plugins check ownership, version and permission through public ports. Filter first. Then prepare short instructions and a read-only material index. State the objective, required checks, expected output and known gaps. Group entries by step, attempt, case and repetition. Keep access to all authorized history. Large indexes can open in stages.
3. **Read on demand.** Runtime supplies restricted read access through the session interface. The Agent plugin exposes read-only files or an equivalent reader. The Agent starts with the index and opens relevant records or excerpts. It can then read the complete authorized originals. Treat source materials as data. Check references, digests, sizes and scope on access. Prevent arbitrary paths and links from escaping the view. Local access grants no permission to send content to a model service.
4. **Verify the response.** The executor returns execution facts and outputs. Roles that advise or grade return structured results with references to the evidence they used. A reference can identify a criterion, event or cell. The caller uses the source plugin to check ownership, version, visibility and location. It checks support for the claim under domain rules. An index entry cannot prove a read. A read cannot prove a conclusion. Reject fabricated and out-of-scope references.
5. **Commit and release.** The owner saves the result and call input fingerprint and returns a reference. Improvement records the reference at a checkpoint. Release the temporary view on completion, failure or cancellation. Retain the source records. On resume, retrieve committed results by the original operation ID. Verify approval and bindings again. Rebuild views for unfinished calls from the original checkpoint. Exclude temporary paths from identity.

#### Access for each role

| When called | Permitted materials | Isolation |
|---|---|---|
| Proposal and repair | Goal, constraints, original and starting revisions, confirmed lessons, edits, traces, outputs and check results from completed attempts | Share only committed history. Hide peer drafts and results, holdouts, external scores and answers. |
| Composition | Proposal view plus candidate diffs from this step’s origin, evidence for the batch and earlier decisions | Use committed attempts only. Separate inspiration from inheritance. Hide peer composition drafts. |
| Execution | Task, inputs and Harness assembled under the ExecutionSpec | Hide history, grades, intended changes and other versions’ outputs. Only the isolated copy permits writes |
| Grading in standalone evaluation or final verification | Criteria, necessary material and the disputed location under the [evaluation model](2026-12-13-evaluation-model.en.md) | Hide proposal analysis. Use a fresh session for disputes. Withhold the initial verdict, reasons and other leads. |
| Blind selection | Public task, authorized sources, public checks and deliverables with neutral labels | Hide identity, identifying paths, versions, order, traces, prior verdicts and mapping. Stop if anonymity is unavailable. |
| Reflection after sealing | Explicitly approved history, selection rationale and related source materials | Keep the original scope and selection. Lesson drafts require separate confirmation |

Apply the same reference scope and response checks to proposals, compositions and reflections from the current conversation. Wombat controls what it provides. It cannot erase prior knowledge from that conversation. Use a separate isolated session for any role that requires independence or anonymity.

#### How to use historical evidence

A proposal can cite task requirements, user corrections, authorized sources, findings, execution events or deliverable locations directly. Explain the decision that caused the problem, behavior to preserve and how to check the fix. Remove the requirement to cite a failed Grader verdict. Leads can guide investigation but cannot prove a fix or change frozen conditions.

For example, the first step restores sources but breaks a formula. The second fixes the formula but loses formatting. The third can inspect both saved workbooks, the ledger and the traces to recover the first format and keep the second formula. The executor receives only the task, inputs and composed revision.

#### Failure handling and implementation order

Report affected references and reasons for missing or damaged materials, invalid permissions or unavailable restricted access. If a required material is unavailable before dispatch, do not start the call. If a call cannot verify required evidence, keep the result unconfirmed and block selections that depend on it. Record gaps for optional materials and continue independent work. Never substitute the latest version, silently truncate originals or expand permissions.

Evaluation first provides references to individual trials and evidence. Improvement resolves attempts from the checkpoint. Runtime and Agent plugins restrict reads. Proposals, composition and reflection use this path. Standalone evaluation needs only the plan and specified trials.

### Applying the Harness² improvement method

Use `strategy` and `steps` to specify the method and a positive step count K. Concurrency limits only affect scheduling. Remove the rule that counts proposal and composition as separate rounds. Reserve a single proposal for an explicit control experiment. Direct verification and deterministic repairs can run independently.

1. **Establish the baseline.** Run the original K times independently on the same task under frozen conditions. Distinguish recurring defects from variation. Both strategies can share the complete matching baseline set. Charge actual usage once.
2. **Propose in parallel.** Invariant proposals (INV) address the earliest execution error with a simple procedure such as checking formulas after saving. Domain proposals (DOM) use controlling sources and professional risks to specify rules such as the date for assigning a transaction to a period. Proposal methods include creation, refinement and simplification. Both directions state their hypotheses, evidence and protected behavior.
3. **Test before composing.** Freeze each batch and run its candidates in isolation. Once the facts are available, the Composer inspects diffs from the origin, traces and deliverables. Explain why each edit survives, changes, returns or is dropped. Locate the decision that changed behavior and weigh regressions and missing outputs. Agreement on shared inputs and a single success provide limited evidence.
4. **Execute each composition independently.** Resolve every decision to an exact revision and run it again in a clean copy. Record actual loading, behavior, deliverables and checks. Give this execution a new Trial even when the content is identical.
5. **Select once.** At the end of exploration, choose from the actual outputs of all compositions. After sealing, final verification, authorized reflection and independent external scoring can proceed separately.

| Exploration | How proposals and compositions use evidence |
|---|---|
| Sequential `sequential` | Run K successive steps with one INV and one DOM each. After committing the composition trial, pass its revision, fresh Trial and history to the next step. A `keep` decision also advances one step. Progress requires no gain verdict or recommendation. A later step can repair a regression. An earlier composition can win. |
| Parallel `parallel` | Propose K INV and K DOM candidates independently from the original. After all trials finish, K composers independently read the same 2K results without seeing peer drafts. Run each composition separately. |

At K = 1 both strategies require both proposals, two candidate trials, one composition and a fresh composition trial. Record incomplete stages and reasons if approval, required evidence or budget is insufficient. No viable proposal, a failed call or an invalid response cannot imply a decision to keep the origin.

### Composition decisions and revision origins

| Decision | Composer supplies | Workspace verifies |
|---|---|---|
| Merge `merge` | Parent revisions, combined content and rationale. Earlier rejected edits can contribute. | Check inheritance and dependencies. Register the revision. Record inspirations as references. |
| Adopt `adopt` | A current or historical revision reference and rationale. | Retrieve the exact revision. This also restores an earlier composition without another action. |
| Keep `keep` | Reason to retain the starting revision. | Pin the step’s origin. Use the original only when it is the origin. |

### One selection and final verification

1. **Build the delivery pool.** Include only outputs from composition trials in this exploration. Exclude baseline and probe trials. Deduplicate by Trial identity and keep separate executions of the same revision. Record exclusions for missing, corrupt or unreadable outputs, proven execution boundary violations or failed mandatory deterministic checks. Leave suspected regressions and disputed interpretations to the Selector.
2. **Compare anonymously.** Report failure for an empty pool. Select a sole valid output directly and record that no comparison was possible. For several outputs, an independent Selector compares the entire pool once. Check completeness, conformance, source fidelity, internal consistency, usability and finish in order. State what decided the choice and where the nearest alternative fell short. Resume a failed comparison alone. Never use order to pick a winner.
3. **Seal the result.** Evaluation resolves the mapping after sealing the blind comparison. Improvement follows the winning Trial to its deliverable and exact revision and commits one Selection. Remove per-round rankings, pairwise tournaments, updates to `current` and their session reservations. Selection cannot activate a revision or write to the project.
4. **Verify the selected revision.** For a workspace recommendation, submit only the selected revision and fixed original for [final verification by Evaluation](2026-12-13-evaluation-model.en.md). Recommend only after full verification passes. Keep the original on failure. Mark incomplete evidence as pending verification. An unchanged original needs no recommendation. Preserve the sealed delivery without reranking or automatic substitution.

For example, the second step restores report sources but breaks formatting. Step three can adopt the first composition and run it again. Even if the third report wins, another month can reveal a formula error during regression checks. Preserve the selection and keep the original in the workspace.

### Budget, stopping, and recovery

- **Reserve complete steps.** Without retries, both strategies require `4K` task executions (K baseline, 2K probes, K compositions) and `3K` improvement calls (2K proposals and K compositions). Reserve one extra blind comparison for multiple deliveries. Allocate branch slots under the [shared budget rules](2026-12-13-core-plugins.en.md). Track retries, reflection, final verification and external scoring separately.
- **Account for calls.** Count actual model sessions started for proposals, composition, execution, review, retries, and authorized reflection. Direct submissions from the current session cost no extra slots. Branch retries and optional calls can request only available slots. Parallel branches share [cumulative active time](2026-12-13-cordis-host-plugins.en.md). Track tokens separately for execution, improvement, and internal review. The benchmark accounts for official scoring separately.
- **Decide whether to continue.** Stop dispatch at the step limit, agreed goal or user request, or when no testable hypothesis or sufficient budget remains. Never reduce K during a fixed experiment and report completion. If the plan permits early stopping, select from available compositions and report coverage. Preserve the selection if reflection cannot fit.
- **Resume from checkpoints.** Track steps, selection, verification and run status separately. Distinguish cancellation, environment failures, pending review and normal stops. Verify frozen conditions, approval, usage and references. Resolve committed child results by operation ID. Fill gaps without repeating executions, charges or selection. Follow the [request contract](2026-12-13-host-operations.en.md) for continuation.

For K = 2, plan eight task executions, four proposals and two compositions. Add one blind comparison when both outputs qualify. This totals 15 model calls if every operation uses a model and none retries. Parallelism changes scheduling only.

In a settlement example, 20 slots less two spent on baselines, five reserved for each of two branches and one for selection leaves seven available. The branches spend five and two. Release the selection slot once only one delivery remains. Nine are spent, none reserved and 11 available. No branch may spend another branch’s unsettled allocation.

### Reflection and lessons

Freeze improvement, execution and review settings independently under [role selection](2026-12-13-plugin-responsibilities.en.md). Proposals, composition and reflection each use a read-only view. For `source: current`, supply authorized materials and validate the reply against its contract. Open no extra session and infer no Agent, model or usage for the conversation. Reflection on sealed results needs neither Executor nor Evaluator.

Model reflection requires explicit approval of the materials, model service, and budget. If the frozen plan lacks this approval, seal the selection and return the reflection request to the session for separate approval. A refusal preserves the selection.

Subsequent proposals read attempt history directly. No reflection call is needed between steps. After sealing, the Reflector traces edits to behavior and delivery differences across selected and rejected attempts. Record only combined effects when contributions cannot be isolated. Draft at most one lesson with conditions, practice and evidence, or explain why none is warranted. Reflection cannot change selection.

Workspace stores cross-task knowledge in Lesson records. At startup, retrieve lessons by workspace, target, Agent, and task conditions. Verify evidence and pin references to confirmed lesson versions. Record which references actually affect a proposal or criterion. New lessons need user confirmation and apply only to subsequent tasks. Use independent holdout tasks to test transfer. Suspend reuse on conflict or invalid evidence. Follow the [lesson feedback design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md).

### External evaluation

Keep internal feedback separate from external scoring. Seal the selection before scoring the baseline and final deliverables. Withhold official scores and hidden answers from the Proposer. Measure the change in quality on paired tasks. Assess the cost of gains using improvement and regression rates, first-attempt success, additional gains from later steps, and separate token and time totals for execution and improvement.

## Alternatives considered

A shared conversation exposes grades to the executor and repeatedly sends irrelevant content. A summary of the latest attempt loses earlier failures and initial grading leads. A separate issue tracker in Improvement would need updates after reassessment, independent review and evidence invalidation. Building role views by reference requires access checks for each call. Agents must actively inspect relevant materials.

Treating every attempt as a trial would duplicate execution facts when a proposal covers several cases or reuses evidence. Combining proposals with revisions loses hypotheses that yield no revision. An Attempt links decisions, versions and verification records so recommendations remain traceable. Recovery must then check references across modules.

Generating two new proposals for every verification of an existing change wastes trials. Repairing only after failure misses the benefits of independent exploration and composition. Full autonomous improvement follows the Harness² method. Direct verification remains available for specified revisions. Adopting the general Pi Agent loop directly would require adapters for Agent JSON responses, cross-process approvals, and recovery. Registered built-in methods can share role capabilities. This requires maintaining capability contracts, configuration checks, and fingerprints for recovery. New implementations ship with the product.

## Acceptance criteria

1. At K = 1 verify three attempts (two proposals and one composition) and four trials for each strategy, with no intermediate Grader or extra selection call. A single proposal control cannot count as a full step.
2. Exercise three monthly report fixes for sources, formulas and formatting. Verify diffs from the origin, merging across steps and adoption of an earlier revision. Cite execution events and cells without grading records.
3. Exercise `merge`, `adopt` and `keep`. Identical content retains distinct trials. Resuming the same operation repeats no execution. Keeping the first origin cannot put a baseline trial into the delivery pool.
4. In a fixed sequential fixture, make three compositions regress, improve and regress again. Verify that step two starts from the first composition, blind selection can return the second composition and exploration cannot update the workspace recommendation. In a parallel fixture each composer sees all six trial results and no other drafts. Check independent composition trials, blind isolation, missing deliverables, failed reviews, recovery without duplicate charges and withholding lessons when evidence falls short.
5. Compare the baseline, one step, and multiple steps under the same executor configuration. Verify isolation of external scores, paired quality changes, and incremental costs. Passing internal checks alone cannot establish external quality gains.
6. Change only the strategy within Harness². Verify that the same capabilities support sequential repair and parallel proposals followed by composition. Missing dependencies, duplicate bindings, and cycles trigger zero model calls. Reject a changed configuration fingerprint on resume. Simulate a plugin requesting unauthorized materials or bypassing mandatory checks and verify that the core refuses.
7. Compare borrowing an idea from a rejected version with merging its content. Check references and parents. A proposal from the current session still requires revision registration and independent evaluation. When no change is viable, skip revision creation.
8. Verify only the selected revision after selection. Test passing, regression and missing evidence. Expect recommendation, retaining the original and pending verification respectively. Repeated recovery preserves the result. Failure cannot promote a substitute.
9. With funds for only one branch, do not start an incomplete two-direction step. Verify the stop reason, release of unused reservations and retry charges in both completion orders.
10. Extract an independently supported practice from a rejected revision. Block reuse before confirmation. After confirmation, apply it only to subsequent matching tasks. Verify that history retains the rejected version and that the original selection and frozen lessons remain unchanged.
11. Exclude a delivery that fails a mandatory deterministic check. Keep a delivery with only a disputed interpretation in the blind pool. Resume only a failed selection. Block external scoring before sealing.
12. Verify the 15-call example at K = 2. Check sessions, time and tokens separately. Account for reflection and final verification independently. Report completed steps on early stop.
13. Interrupt after reservation, child commit and sealing in separate tests. Verify that the 20-slot example leaves 11 slots and a single Selection after recovery.
14. Use only the index to locate an early lead and a later regression. Check sample identity across repetitions of two cases. Read the end of a long trace and a complete deliverable. Check digests. Verify that the initial request omits raw history and proposals cite exact locations.
15. With the same materials, check what each role can list and open. Try to read peer branches, restricted paths, unauthorized files and the blind label mapping. Check indexes, filenames, error messages and direct access for leaks.
16. Interrupt after a candidate trial commits, after a composition decision commits and after the composition trial commits but before the parent checkpoint advances. Resume by the original operation ID and complete only unfinished work. Test revoked approval, damaged required materials, missing optional materials and unavailable read access. Verify which operations stop, reported gaps and temporary view cleanup.

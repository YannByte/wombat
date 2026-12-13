# Decision note: Propose, execute, and evaluate changes to the workspace Harness

[中文](2026-12-13-harness-improvement-loop.md) | English

Status: proposed

## Problem

Wombat aims to improve the quality of work that an Agent delivers on real tasks. A fixed sequence of two proposals, composition, and repair adds trials even for simple problems. If the Proposer sees only the last failure, it can repeat earlier mistakes. The first eligible candidate can leave room for improvement. A rejected candidate can reveal a useful change in behavior. The runtime must answer two separate questions. Which version should it retain? Is another attempt worthwhile?

## Proposal

The improvement loop in the [application architecture](2026-12-09-harness-rsi-application-architecture.en.md) has three nodes. They are Propose, Execute, and Evaluate. The Proposer selects a change. Wombat controls evidence access, trials, version selection, and budgets.

This decision supersedes the fixed proposal and composition schedule in [framework Slice 4](2026-12-11-harness-rsi-framework-design.en.md) and the [orchestration design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md). The existing role contracts still govern isolation, itemized grading, blind comparison, reselection, human review, and lesson confirmation. The [domain Agent runtime](2026-12-12-wombat-agent-runtime.en.md) still handles user interaction and authorization.

### Architecture principles and layers

Pi separates model access, the Agent runtime, and the interactive interface. DeepSeek Harness registers implementations against service contracts and assembles plugins through configuration. Harness² illustrates parallel exploration, successive improvement, composition, selection, and lesson feedback. See the [decision references](../../REFERENCES.md). Wombat keeps a small core and uses plugins to orchestrate improvement strategies.

| Layer | Responsibilities | Boundary |
|---|---|---|
| Entry points and sessions | The CLI, host Skill, and current session submit goals, approvals, and stop requests. They display progress and candidate diffs. | All use the same application entry point. Subscribing to progress again cannot replay a trial. |
| Loop core | Prepare role context, reserve budget, advance through Propose, Execute, and Evaluate, save checkpoints, and commit selections. | Only the core can advance rounds and update `current`. Check permissions, evidence, and budget before acting on plugin recommendations. |
| Orchestration and capability plugins | An orchestration plugin plans the next batch. Capability plugins propose, execute, review, compare, or reflect. Host plugins supply the ports supported by the selected host. | Plugins use named contracts and return plans or evidence. They cannot directly schedule other plugins, change history, or authorize writes. |
| Domains, ports, and infrastructure | `Change` owns revisions, `Evaluation` validates verdicts and eligibility, and `Lesson` owns lessons. Host ports and infrastructure provide isolation, evidence access, locking, and cancellation. | Application services pass stable references through domain entry points. Model or strategy changes cannot bypass these rules. |

Following Pi's `prepareRequest` pattern, build each role's context from verified records before each call. Keep full evidence locally under the applicable permissions. Following the `finishTurn` pattern, commit one selection and reconcile the budget when a batch completes. Initial runs and recovery use the same path. On cancellation or failure, save the facts and stop scheduling. One Wombat round can require several model calls.

### How plugins orchestrate an improvement

Register built-in strategies, capabilities, and hosts as specified in [Cordis and host plugin composition](2026-12-13-cordis-host-plugins.en.md). That decision supersedes the original manual assembly choice. This section describes how each improvement uses the assembled capabilities.

1. **Assemble.** Each plugin declares its ID, version, capabilities, and dependencies. A plan selects one orchestration plugin, implementations for the proposal strategies, one executor adapter, and ordered evaluation checks. Enable anonymous comparison and reflection as needed. Freeze plugin versions, configuration, order, and model bindings. Report missing required capabilities, multiple providers for a single binding, or dependency cycles before any model call.
2. **Plan the next batch.** The orchestration plugin's `next` reads frozen goals, visible history, the last selection, and remaining budget. It returns a reason to stop or a batch of proposal requests. Each request specifies only a configured strategy, a starting version, and evidence references. The core validates requests before invoking capability plugins. Dispatch one batch at a time and collect its results before deciding again.
3. **Execute and finalize.** The core invokes plugins at each node and enforces all frozen mandatory checks. Selection can use anonymous comparisons. Only versions eligible under domain rules can win. Release invocation resources on completion or interruption. Resume only with the original configuration fingerprint. A plugin change requires a new plan. Progress events serve only the interface and reports.

```ts
type Next =
  | { action: 'stop', reason: string }
  | { action: 'run', batch: readonly ProposalRequest[] }

interface Orchestrator {
  next(context: Readonly<RoundContext>): Next
}
```

For example, a sequential configuration requests one proposal at a time and uses the previous failure to decide whether to repair or stop. A parallel configuration requests independent general and domain-specific proposals in the first round. It can request composition in the next round if the evidence supports it. Both configurations can share execution and evaluation plugins. A new exploration strategy implements `next` and registers a configuration without adding a strategy branch to the loop. These two built-in configurations illustrate composition. The identifiers are examples for this proposal.

```ts
const shared = {
  propose: ['invariant', 'domain-specific', 'repair', 'compose'],
  execute: 'isolated-trial',
  evaluate: ['required-checks', 'content-review'],
  compare: 'blind-comparison',
  reflect: 'lesson-draft',
}

const sequential = { ...shared, orchestrator: 'sequential' }
const parallel = { ...shared, orchestrator: 'parallel' }
```

Configuration determines which capabilities are available. The orchestration plugin reads context and returns a nonempty batch or a reason to stop. All model calls go through controlled ports provided by the core. Built-in plugins are trusted code. An in-process contract cannot isolate arbitrary third-party code.

### One improvement history

This model shows the relationships between records. The application service resolves references to existing revisions, trials, and verdicts. It avoids a second copy of the conversation or evidence.

```ts
interface Improvement {
  task: Task
  baseline: Baseline
  current: HarnessRef
  lessons: LessonRef[]
  history: Iteration[]
  selections: Selection[]
  budget: Budget
}

interface Iteration {
  round: number
  proposal: Proposal
  execution: Execution
  evaluation: Evaluation
}

interface Proposal {
  strategy: StrategyId
  parents: HarnessRef[]
  hypothesis: string
  evidence: EvidenceRef[]
  harness: HarnessRef
}

interface Selection {
  round: number
  candidates: HarnessRef[]
  selected: HarnessRef
  reason: string
  evidence: EvidenceRef[]
}
```

First, freeze the task, inputs, goals, behavior to preserve, criteria, and applicable lessons. Execute and evaluate the original Harness once to establish the fixed baseline. Initially, `current` points to the original. Reuse a baseline only if the conditions match and its evidence is verifiable. If goals or rules change, create a separate plan and retain the original records.

Each candidate attempt corresponds to one `Iteration`. The proposal identifies the starting revision, change, hypothesis, and supporting evidence. The execution identifies the assembled version, host, model, trace, deliverables, duration, and usage. The evaluation links each verdict to its evidence and comparison reference. On interruption, preserve completed stages and identify gaps. Never fill missing results with empty records.

### Three nodes

| Node | Responsibility and output | Evidence boundary |
|---|---|---|
| Propose | Identify the behavior to improve. Supply a testable hypothesis, evidence references, and a candidate diff within scope, or explain why to stop. | Read goals, the original and current versions, authorized prior attempts, and confirmed lessons. Use a local read-only index to inspect full commands, tool outputs, traces, inputs, and deliverables on demand. Treat materials as data. |
| Execute | Freeze the exact revision. Assemble the Harness in the native host layout in a clean copy. Run the task independently and save execution evidence. | Use the same task, inputs, executor model, reasoning effort, tools, and permissions across versions. Withhold proposal analysis, internal reviews, hidden rules, and other versions' deliverables. |
| Evaluate | Run deterministic checks first. Use independent review or blind comparison as needed. Cite evidence for gains, regressions, remaining defects, and unconfirmed findings. | Give the Grader only the materials needed for each check. Give the Comparator only anonymous outputs and comparison criteria. Seal the result before revealing identities. Executor claims cannot replace evidence. |

Select models independently for the three roles. The current session can submit a proposal under the same contract. Record its source and isolate execution and review. Proposal plugins can generate general or domain-specific proposals. They can also repair, combine, or simplify existing proposals.

### Exploration and composition

By default, a round tests one candidate. In parallel exploration, general and domain-specific proposals can start independently from the same version. Both see the same completed history. Neither sees the other draft or results in this round. Freeze the entire batch before execution and evaluation. Respect the concurrency limit. Record each candidate separately under the same round number.

Composition (Compose) is an optional proposal strategy for a later round. When attempts provide complementary evidence, the Composer can inspect completed diffs, decisions, deliverables, traces, and individual verdicts. This includes supported parts of rejected versions. Parallel exploration combines results from a batch. Successive rounds can also draw on earlier rounds. The Composer can suggest retaining an existing revision, subject to selection rules. For a new diff, record its sources in `parents`, freeze a new revision, and run and evaluate it independently. A combined version cannot inherit its parents' verdicts.

### Evaluation and selection

Evaluate answers three questions for each candidate. Did the Harness load? How did behavior change? Did the quality of the deliverable improve? A trace can show that the Executor reopened a monthly report. To establish that totals are correct, check the saved formulas and amounts. Mark insufficient evidence as unconfirmed. Use behavior changes to explain results and inform proposals.

Selection (Select) determines which version to keep at the end of a round. Reuse existing verdicts for the same evidence. The published Harness² experiment selects only from final compositions. A workspace needs the original and earlier successful changes available if a composition regresses.

1. **Build the candidate set.** Deduplicate the baseline, current version, and completed independent and combined attempts by exact revision. Retain linked trials, verify conditions and evidence, and record reasons for exclusion. The baseline remains available to keep the workspace unchanged.
2. **Check eligibility.** Each recommended candidate must improve a target relative to the baseline, pass all mandatory checks, and preserve required behavior. Exclude candidates that lack evidence, cannot be compared, or fail requirements. Keep the original if none qualify. Select a sole eligible candidate without another model call.
3. **Compare eligible versions.** Apply the frozen criteria first. Use planned blind comparison if open-ended quality needs judgment. A preference cannot override a mandatory failure. Require evidence of further gains to replace an eligible current version. For a tie, insufficient anonymity, or inconclusive evidence, keep the valid current version and list tied candidates. Never select by completion order or the first array entry.
4. **Record the selection.** Save candidate references, the selected version, the reason, and evidence for each round. Verify the last selection at completion. If its evidence fails, repeat selection under the same rules and record the reason. Updating `current` changes only the starting point for exploration. Workspace writes, reselection, and undo retain the framework's confirmation and version checks.

For example, test A and B independently in round one. A restores missing monthly report data and preserves required behavior. B improves formulas but damages formatting. Keep A. In round two, start from A and use B's formula check to propose C. If C regresses, retain A for delivery. This takes three candidate attempts in two rounds, plus the baseline.

### Budget, stopping, and recovery

- **Reserve before dispatch.** Freeze `maxRounds`, `maxSessions`, and `timeoutMs` at startup. The baseline consumes sessions and time but no candidate round. A new composition occupies a new round. Parallel branches share the budget. Reserve sessions for proposals, execution, and mandatory review across the batch before dispatch. Reduce the batch or stop if too few sessions remain. Never skip mandatory evaluation.
- **Account for calls.** Charge one slot per model session actually started, including retries, composition, blind comparison, and authorized model reflection. Release unused reservations. Deterministic checks, archive reads, and waiting for human input consume no model sessions. Use elapsed run time and a common deadline for concurrent branches. Record token usage for execution and improvement separately. The benchmark accounts for official scoring separately.
- **Decide whether to continue independently.** After adoption or rejection, continue only with a specific problem, a new testable hypothesis, and sufficient budget. End when goals are met, the Proposer stops, a proposal repeats without new evidence, the plan's limit on attempts without progress is reached, or the budget runs out. If reflection cannot fit, keep the selection and report that reflection was skipped.
- **Resume from checkpoints.** Record selection, run status, and stop reason separately. An early winner can be delivered with budget left. Keep cancellation, environment failure, and pending review distinct. Verify the request, frozen conditions, spent budget, and evidence before continuing unfinished stages. Replaying a request cannot repeat work, charge twice, or duplicate a selection.

### Reflection and lessons

`history` retains all attempts within the task. The next proposal analyzes earlier results. After the final selection is sealed, reflection (Reflect) uses authorized winning and rejected revisions, selection reasons, and execution evidence. Distinguish observations, effects attributable to specific edits, and hypotheses to test. If effects cannot be separated, record only the combined effect. Reflection cannot change the sealed selection.

`Lesson` stores knowledge across tasks. At startup, retrieve lessons by workspace, target, host, and task conditions. Verify evidence and pin selected confirmed revisions in `lessons`. Record which references actually affect a proposal or criterion. New lessons need user confirmation and apply only to subsequent tasks. Use independent holdout tasks to test transfer. Suspend reuse on conflict or invalid evidence. Follow the [lesson feedback design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md).

### External evaluation

Follow the [WorkBuddy-Bench decision](../process/2026-12-12-workbuddy-benchmark.en.md) to separate internal feedback from the official judge. Seal the selection before scoring the baseline and final deliverables. Withhold official scores and hidden answers from the Proposer. Measure the change in quality on paired tasks. Assess the cost of gains using improvement and regression rates, first-attempt success, additional gains from later rounds, and separate token and time totals for execution and improvement.

## Alternatives considered

Two fixed proposal directions followed by composition make strategies easy to compare, but consume extra sessions and limit when repair or simplification can occur. Retain this option for complex tasks. Adopting the general Pi Agent loop directly would require adapters for host JSON responses, cross-process approvals, and recovery. Explicitly registered built-in plugins support different strategies within one loop. This requires maintaining capability contracts, configuration checks, and fingerprints for recovery. New implementations ship with the product.

## Acceptance criteria

1. Use one task to test first-attempt success, a voluntary stop, budget exhaustion, and an interrupted review. The benchmark can score a first-round winner even when another round is available. Repeating the request adds no executor or judge calls.
2. Run three attempts on a monthly report. The first restores missing data but leaves a formula error. The second fixes the formula but damages formatting. The third proposal can inspect both complete evidence sets and retain useful changes while starting from the original. Only a version that meets all requirements qualifies.
3. Continue after a version qualifies. Verify that later regressions preserve the earlier selection, missing load evidence cannot establish activation, and a repeated proposal without new evidence starts no trial. Keep the real workspace unchanged throughout.
4. Verify two independent candidates in parallel. Isolate the proposals, withhold identities from blind comparison, and run any combined version separately. Reverse completion order and confirm that evidence still determines selection. Recovery must not repeat completed executions.
5. Compare the baseline, one round, and multiple rounds under the same executor configuration. Verify isolation of external scores, paired quality changes, and incremental costs. Passing internal checks alone cannot establish external quality gains.
6. Change only the orchestration plugin. Verify that the same capabilities support sequential repair and parallel proposals followed by composition. Missing dependencies, duplicate bindings, and cycles trigger zero model calls. Reject a changed configuration fingerprint on resume. Simulate a plugin requesting unauthorized materials or bypassing mandatory checks and verify that the core refuses.
7. Plan two parallel proposals with only enough sessions for one complete attempt. Reduce the batch or stop as planned. Verify that unused reservations are released, retries consume new sessions, and a sole eligible version needs no extra selection call. Stay within budget in either completion order.
8. Extract an independently supported practice from a rejected revision. Block reuse before confirmation. After confirmation, apply it only to subsequent matching tasks. Verify that history retains the rejected version and that the original selection and frozen lessons remain unchanged.

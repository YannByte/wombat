# Decision note: Minimal Improvement contract and the Improver plugin

[中文](2026-12-14-improvement-contract.md) | English

Status: proposed

## Problem

Different methods can improve the same monthly report workflow. If the core service requires two proposal directions, composition and blind comparison, a change of method also requires changes to run management. The core service checks authorization for all methods.

## Proposal

**Exploration represents one improvement run. Each Attempt records one approach to a change.** Improvement manages the exploration. Improver organizes attempts. The [Improvement Harness](2026-12-13-harness-assets.en.md) fixes the method, roles, capabilities and experience for the run. The Execution Harness is the target. When models are needed, improvement and execution can use different Agents and models.

This decision assigns [direct orchestration](2026-12-14-propose-probe-compose.en.md) to [Harness²](2026-12-13-harness-improvement-loop.en.md). It supersedes separate registration of strategies, proposers, composers and reflectors in [plugin responsibilities](2026-12-13-plugin-responsibilities.en.md). Keep distinct role contracts, isolation and the [core plugin](2026-12-13-core-plugins.en.md) rules for dependencies, authorization and recovery.

### How Exploration manages attempts

| Phase | What Exploration records |
|---|---|
| Start | Stable ID, references to the target Harness snapshot and any available task snapshot, goal, protected behaviors, editable scope, initial feedback, verification requirements, budget, Improvement Harness fingerprint and version references |
| Progress | Link committed attempts by ID. Save method checkpoints, usage and evidence gaps. Completion order in parallel runs does not determine ancestry |
| End | Stop reason, candidate revisions and verification evidence. Link a Selection if the method selects a deliverable. Link later reflections and draft lessons by exploration ID. Preserve sealed results |

An Attempt tracks one proposed change or decision. It can involve several role calls and trials or end without a viable edit. An exploration can have no attempts. Baseline executions supply evidence and do not count as attempts.

| Attempt record | Constraints |
|---|---|
| Identity and origin | Assign a stable ID within the exploration. Reference the baseline or exact parent revisions. A merge can have several parents. List sources of inspiration as evidence |
| Evidence and decision | Reference feedback and explain the change or why it could not proceed. Link method-specific proposals, composition decisions or predictions as needed |
| Revision and verification | Link at most one exact revision and any number of check, trial, assessment or comparison references. Adopting a version unchanged can reuse its reference |
| Outcome | Record observed changes, failures, interruptions and gaps. Preserve actual progress if a revision or verification is missing |

Add evidence to the same attempt when checking a change again. A new change or composition decision starts a new attempt even if it selects the same version. Each controlled operation has a separate ID. Use that ID to retrieve results on resume. Workspace, Rules and Evaluation retain their respective originals.

### Minimal core service contract

These domain operations describe collaboration. Public entry points follow the [shared operation contract](2026-12-13-host-operations.en.md).

| Contract | Data and meaning |
|---|---|
| `ImprovementRequest` | `target` references the target Harness. `goal` binds the task, desired behavior, protected behaviors and scope. `feedback` references authorized task records, user corrections, findings or trial evidence. `budget` limits only independent Wombat runs. Configuration selects the method and roles with explicit overrides |
| `improvement_start` | Start from authorized materials, a finding or a completed baseline as the frozen plan requires. A proposal alone needs no baseline. Verify scope, authorization and bindings. Return an `ImprovementResult` |
| `improvement_status`, `improvement_resume`, `improvement_stop` | Look up a run by project and exploration ID. Resume and stop also require a segment ID. Resume only unfinished operations and account for started operations on stop |
| `ImprovementResult` | `explorationId` identifies the exploration and `methodRevision` pins the method. `runState` reports progress and usage. `attempts` preserves attempts and `candidates` lists nominated revisions. `selection` identifies the selected trial and its files. Only static rechecks use `verification`. `gaps` lists missing evidence and `lessons` references confirmed lessons used in this run. Reflection drafts are stored separately |

Keep existing operations for suggestions from the current conversation, selection queries and reflection requests. Delivery selection grants no permission to change the active revision or write to the workspace.

### Direct drafts and exploration handoffs

Register existing candidates with [Workspace](2026-12-13-harness-assets.en.md). Existing revisions can go directly to Evaluation. Improvement starts an exploration only when a method must organize attempts. It freezes goals, protected behaviors and scope, selects a method, exposes the next role task, accepts validated results and links candidates to evidence. It can request verification, select a result or explain why none qualifies. Status queries, task retrieval and review of existing deliveries never advance exploration.

[Role handoffs](2026-12-22-host-native.en.md) separate executor selection, permission for materials and actions, and the individual independent run budget. Bind executors by role. Never infer their source from a budget. Direct host collaboration creates no budget or reservations. Submitting an answer verifies only that task. Later model calls and trials require matching authorization. On resume check the original scope, revisions, execution conditions and committed results. Fill only gaps.

### Minimal method contract

Improvement defines one method interface. Cordis injects one trusted implementation for the selected binding.

```text
Improver.plan(request, options) → ImprovementRequirements
Improver.improve(context) → ImprovementOutcome
```

- **Plan.** Declare capabilities, session roles, estimated cost and verification mode before dispatch. Freeze the method version and requirements. The approved budget caps actual use.
- **Input.** `ImprovementContext` contains a read-only exploration view, remaining budget, run controls and restricted operations for this run. Methods read evidence by reference. The context exposes no full core services, storage or session providers.
- **Calls.** Methods schedule attempts, record progress and register revisions through restricted operations. They can request static rechecks, trials or comparisons as needed. Model roles read only authorized materials. Improvement checks access, reserves budget and commits result references for each call.
- **Return.** A method submits attempt IDs, reasons, gaps and one decision. The core resolves candidates against committed history and rejects direct nomination of another exploration’s attempts, duplicate nominations and incomplete delivery pools. Verify the source before referencing earlier evidence in a local attempt. Methods cannot seal selections or authorize writes.

| Decision | Checks and next action |
|---|---|
| `no_change` | Require an empty candidate list. Keep evidence of skipped attempts or failed rechecks |
| `review` | For review only. Check the attempt, evidence and exact revision. Mark behavior as unverified for a proposal alone. If the plan requires a static recheck, verify its result against the original finding and that revision |
| `verify` | Check execution evidence for one attempt against the frozen criteria. Return the revision and comparison. Leave unassessed items open |
| `select` | Require the complete delivery pool from authorized roles, including controls. Compare, seal the selection and return references to the delivery |

The [Harness² modes](2026-12-13-harness-improvement-loop.en.md) Suggest, Quick and Full normally end with `review`, `verify` and `select`, respectively. The method interprets the modes. Only Full requires selection. Report why no delivery qualified if the pool is empty. Improvement neither decides whether to change the workspace nor starts another evaluation automatically.

- **Recovery.** Verify authorization and the snapshot again. Call `improve` with the same method and committed history. Retrieve completed results by operation ID. Method instances and role sessions need not stay alive. Reject a changed configuration on resume. Never substitute another implementation silently.

### Two levels of feedback

Within a task, later attempts use earlier revisions and execution evidence. The Improvement Harness snapshot stays fixed. Across tasks, reflection extracts supported practices from sealed explorations and links reusable components. After user confirmation, later explorations can select these lessons and record their effect on proposals or compositions. Insufficient evidence can yield no lesson.

For example, a change makes the Agent reopen a monthly report and check formulas before delivery. Next month, the improvement Agent can consult the verification Skill and check the new column names and dependencies. To test whether the lesson helps the improvement Agent, compare snapshots with and without that lesson. Hold the starting point, task, models and budget fixed. Independently compare quality and usage on held-out tasks. A selected report establishes only the outcome of that choice.

## Alternatives considered

Hardcoding Harness² in the core would impose two proposal directions and composition on every method. A generic node engine would need a scheduling protocol. Attempt records changes and evidence consistently. Each method must interpret its history and save its recovery position. Reading history requires no original method plugin.

The initial design includes two methods. [Rules](2026-12-14-rule-based-improvement.en.md) proposes deterministic repairs. [Harness²](2026-12-13-harness-improvement-loop.en.md) uses task feedback for recursive improvement. The other examples test the interface boundaries.

| Method | One attempt | Method decisions |
|---|---|---|
| Harness² | One candidate or composition decision | Proposal directions, batches and selection pool |
| Version composition | Mutate a parent or merge versions | Candidates that excel on individual cases and parent selection |
| History search | Propose a version after searching history | Which historical implementations, scores and traces to inspect |
| Component editing | Edit a component and predict gains and risks | How to check predictions in the next round |
| Component simplification | Temporarily remove a setting and run regression tests | Ablation order and tradeoffs between quality and usage |
| Rules | Fix a broken reference and recheck it | Derive the repair from evidence without a model, trial or delivery selection |

## Acceptance criteria

1. Switch between Rules and Harness² without changing the core contract or entry points. Rules records an attempt with check evidence without a model, Evaluation or Selection. If the chosen method is missing, reject automatic substitution. Keep history queries and unrelated evaluations available.
2. Interrupt after trial commit and before the parent checkpoint update. Preserve exploration and attempt IDs on resume. Count the trial and usage once. A fresh test adds a trial. Reject unauthorized evidence access, excess dispatch and forged selections.
3. Cover no viable change, a chosen delivery with failed verification, and no supported lesson. Explain each case without automatic writes.
4. Check that lessons affect only later authorized explorations. Record use, changes to proposals or compositions and observed gains on held-out tasks separately.
5. Test direct verification of existing candidates, host proposals without a budget and authorized independent exploration. After a pause, resubmit an accepted answer and verify no duplicate registration, extra session or budget reset.

# Wombat architecture

[中文](architecture.md) | English

Wombat compares task outcomes to improve the workspace Harness. The local TypeScript monolith follows the [core plugin decision](../decisions/proposed/architecture/2026-12-13-core-plugins.en.md). See [Workspace](../../plugins/workspace/README.md) for asset and write rules.

## Core modules and dependency direction

Arrows point from callers to the public services they need.

```text
Improvement → Inspection → Workspace
Improvement → Evaluation → Workspace
Improvement → Workspace
```

| Core plugin | Decisions | Records |
|---|---|---|
| Workspace | Which assets are effective and which revision can be applied or undone | Harness, HarnessAsset, Revision, Task, Case, Suite, Fixture, Lesson, Receipt |
| Inspection | Whether configuration is sound and which issues remain unconfirmed | InspectionResult, Finding |
| Evaluation | How well the Agent completed the task, which results are comparable, and how quality, behavior, and efficiency changed | Plan, Trial, Assessment, Comparison, execution evidence, and run progress |
| Improvement | Which batch to try, whether the budget is sufficient, which version to retain, and when to stop | Exploration, Proposal, Selection |

Workspace reads selected tasks through the source Agent plugin. Evaluation manages trials. Each owns its execution records. The entry passes references for the source to verify. Reassessment preserves prior verdicts.

## Composition by task

The current Agent uses the [main Skill](../../plugin/README.md) to call [public operations](../decisions/proposed/architecture/2026-12-13-host-operations.en.md) through the CLI. Users and scripts can invoke it directly. Plugins declare operations and effects. Runtime binds handlers. A trusted entry records approval. Business modules verify it per operation. Apply and undo each require separate approval.

| Task | Core plugins | Capabilities bound as needed |
|---|---|---|
| Read configuration | Workspace | Agent plugin, Storage |
| Inspect or recheck | Workspace, Inspection | Agent plugin, Inspector, Storage |
| Review, apply, and undo | Workspace | Storage, locks, and controlled file operations. As needed, the entry point retrieves the selection from Improvement and asks Evaluation to verify evidence. Workspace checks approval of the cumulative diff or the receipt for undo |
| Query status or generate reports | Read services of the record owners | Storage, plus Renderer for reports |
| Rescore archived evidence | Evaluation | Storage, selected Evaluators and a review Agent if needed |
| Verify activation, compare versions, or run a regression suite | Workspace, Evaluation and optional Inspection | Executor for new trials. Evaluator for assessment |
| Improve iteratively or compare before and after with WorkBuddy | Workspace, Evaluation, Improvement and optional Inspection | Use Strategy and Proposer. Use Reflector with approval |

Renderer generates reports from committed results. External benchmarks score independently after selection is sealed. Proposers cannot see judge results.

## Runtime and plugins

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) uses Cordis for composition. A Binding fixes the plugin, behavior revision and effective settings.

[Plugins](../decisions/proposed/architecture/2026-12-13-plugin-responsibilities.en.md) can share a source package. Register an Agent plugin per product, an Inspector per rule group, an Evaluator per assessment method and a Strategy per exploration policy.

Register components with `ctx.use` per request. Cordis activates and releases services by dependency. Dispatch when the required Fibers are ready. Child scopes reuse services and isolate sessions, processes and copies. RunContext carries cancellation, deadlines, progress and budget.

### Choosing Agents and models

Agent plugins declare availability, models, Harness, trace and session capabilities. The executing Agent is the default target. Evaluation fixes the executing Agent, model, effort and speed for Harness comparisons. Improvement selects its own Agent and model or accepts proposals and reflections from the current conversation.

Runtime defines Session and StructuredCall interfaces and verifies each role’s AgentSelection without silent substitution. Cordis injects execution session access into Executor and independent read-only session access into the improver and reviewer.

Workspace resolves [assets and dependencies](../decisions/proposed/architecture/2026-12-13-harness-assets.en.md) using the target Agent’s rules. Revisions fix edits and dependencies. Evaluation records assembly, loading and outcomes separately.

## Static inspection

[Inspection](../decisions/proposed/architecture/2026-12-13-inspection.en.md) applies Inspector rule groups to read-only facts from Workspace and records coverage, findings and suggestions. Checks and rechecks call no model. Improvement can cite findings. For static prerequisites, the caller supplies verified evidence for Evaluation to check before dispatch.

## Independent evaluation

The [evaluation model](../decisions/proposed/architecture/2026-12-13-evaluation-model.en.md) focuses on task quality. A Plan fixes the task, case purposes, repetitions, versions, variables and rules. Each Trial has one ExecutionSpec. The local Executor runs the task in an isolated copy, seals evidence from the SessionTurn and deliverables, and cleans up. Evaluation checks the ExecutionResult against sealed evidence and validates each Evaluator verdict before it saves an Assessment.

Comparison aligns verdicts or compares anonymous deliverables blindly. Pair by case and repetition. Aggregate within each case, then weight comparable cases equally. List coverage gaps separately. Measure quality, behavior and efficiency separately. Reassessment and comparisons can reuse verified materials. Individual and batch runs share progress, cancellation and checkpoint handling.

## One improvement round

[An Exploration](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md) pursues one goal and can span several cases. Improvement freezes the edit scope, behavior to preserve, evaluation requirements, available lessons, strategy, and budget. The baseline references the original and its evaluation evidence throughout. The current version starts at the original. Each round has three nodes.

1. **Propose.** Strategy suggests a batch based on history and budget. Improvement checks scope and reserves budget. A Proposer or the current session submits a Proposal with a hypothesis, supporting evidence, change, and verification method. Workspace registers the exact revision.
2. **Execute.** Executor prepares isolated copies in the target layout, runs with identical inputs, settings, tools and permissions and saves traces and deliverables.
3. **Evaluate.** Evaluation runs deterministic checks, then independent review or blind comparison as needed. It assesses loading, behavior changes, and output quality separately and determines eligibility for comparison.

Targeted verification can eliminate candidates. After full verification, Improvement checks gains against the baseline, mandatory criteria, and protected behavior before considering a replacement for the current version. It commits one Selection per round. The proposal cites inspiration. The revision records parents whose content it merged. A new composition requires independent verification in the next round.

Selection only updates the current version within the exploration. Improvement decides separately whether to continue. After the final selection is sealed, an authorized Reflector can draft lessons for Workspace to store. Reuse requires user confirmation and an applicability check.

## Runs, storage, and recovery

[Local Storage](../decisions/proposed/architecture/2026-12-13-workspace-storage.en.md) isolates each project. Each module uses its own ports. Case, Suite, and Lesson files define current content. Snapshots freeze run inputs. `workspace.db` records bindings, assembly fingerprints, progress, consumption, evidence references, and approvals. Edited lessons require fresh approval.

EvaluationRun, SuiteRun, and Exploration each persist RunState. Parents reserve by stage and settle increases in child usage. Parallel time counts once. Pausing freezes the balance. Interruption stops dispatch and bounds cleanup. On resume, Runtime verifies the binding fingerprint and rebuilds the scope. Business modules acquire a lease, verify authorization and frozen conditions, and fill only gaps. Changed conditions preserve history and require a separate plan or exploration. Queries and subscriptions never replay work.

Record the operation ID and input fingerprint before cross-module calls. The owner publishes material, commits records, and returns a reference. The caller saves it before advancing its checkpoint. Recover results by the original ID after interruption.

## Source layout and dependencies

`runtime/` accesses external capabilities through interfaces. Storage implements file access, transactions and leases. The proposed layout groups product adapters under `plugins/agents/`.

```text
runtime/
protocol/
plugins/
  workspace/      inspection/   evaluation/    improvement/
  agents/
    codex/        claude-code/  dsh/
  inspectors/     storage/
  executors/      evaluators/   renderers/
  strategies/     proposers/    reflectors/
apps/
  cli/
plugin/skills/wombat/
benchmarks/workbuddy/
```

`protocol/` defines portable contracts. The entry validates complete requests and responses. Plugins validate parameters, objects and stored records. Runtime imports only common errors and run state. Improvement owns its budget and validation scope. The baseline plan stores only their fingerprint. The entry checks it before attaching the improvement plan.

Each core plugin exposes public interfaces through `index.ts`. Code in `services/` calls rules in `domain/` and uses narrow interfaces in `ports/`. Capability plugins implement these ports. Plugins use public contracts and cannot import each other’s implementations or read each other’s storage directly.

Only Runtime composition code and each plugin's `plugin.ts` registration entry may reference Cordis. Only the composition root knows the full set of plugins. Domain models, business services, public protocols, and persistent records remain independent of Cordis. See the [delivery workflow](workflow.en.md) for development checks.

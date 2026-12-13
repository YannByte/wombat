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

Workspace reads selected real tasks through the Host on demand. Evaluation manages controlled trials. Each owns its ExecutionRecords. The entry passes references and the source plugin verifies the evidence. Reassessment preserves the verdicts cited by earlier selections.

## Composition by task

The host Agent interprets requests. The [main Skill](../../plugin/README.md) calls [public operations](../decisions/proposed/architecture/2026-12-13-host-operations.en.md) through the CLI. Users and scripts can call the CLI directly. Plugins declare operations and effects. Runtime binds handlers. A trusted entry records Approval. Business modules verify it on each operation. Apply and undo each require separate approval.

| Task | Core plugins | Capabilities bound as needed |
|---|---|---|
| Read configuration | Workspace | Host, Storage |
| Inspect or recheck | Workspace, Inspection | Host, Inspector, Storage |
| Review, apply, and undo | Workspace | Storage, locks, and controlled file operations. As needed, the entry point retrieves the selection from Improvement and asks Evaluation to verify evidence. Workspace checks approval of the cumulative diff or the receipt for undo |
| Query status or generate reports | Read services of the record owners | Storage, plus Renderer for reports |
| Rescore archived evidence | Evaluation | Storage, selected Evaluators and a review host if needed |
| Verify activation, compare versions, or run a regression suite | Workspace, Evaluation and optional Inspection | Executor for new trials. Evaluator for assessment |
| Improve iteratively or compare before and after with WorkBuddy | Workspace, Evaluation, Improvement and optional Inspection | Use Strategy and Proposer. Use Reflector with approval |

Renderer generates reports from committed results. External benchmarks score independently after selection is sealed. Proposers cannot see judge results.

## Runtime and plugins

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) uses Cordis Core to register plugins, inject services and manage scopes. A Binding records the selected plugin, behavior revision, and effective configuration for each consumer port.

[Plugin responsibilities](../decisions/proposed/architecture/2026-12-13-plugin-responsibilities.en.md) follow what must be selectable independently. Register one Host per Agent product, one Inspector per rule group, one Evaluator per assessment method and one Strategy per exploration policy. A source package can contain several plugins.

Plugins use native Cordis APIs to declare dependencies and expose services. Runtime creates a Cordis Context for each request and registers selected components with `ctx.use`. Dispatch waits for the required Fibers. Cordis activates and releases services in dependency order. Nested calls reuse them. Child scopes isolate sessions, processes and copies. RunContext carries a cancellation signal, deadline, progress sink and budget port.

Runtime defines Session and StructuredCall. Host implements native sessions. Cordis injects read-only sessions into Improvement and execution sessions into Executor. Reviewers use separate read-only sessions. Proposals and reflections can come from the current conversation. Each role selects a host, model and reasoning effort.

Host also supplies discovery and transcript access. Workspace uses host rules to resolve [assets, scopes and dependencies](../decisions/proposed/architecture/2026-12-13-harness-assets.en.md). Assets can include files or capabilities. A revision fixes edits and dependencies. Evaluation records assembly, loading and outcomes without changing asset definitions.

## Static inspection

[Inspection](../decisions/proposed/architecture/2026-12-13-inspection.en.md) applies Inspector rule groups to read-only facts from Workspace and records coverage, findings and suggestions. Checks and rechecks call no model. Improvement can cite findings. For static prerequisites, the caller supplies verified evidence for Evaluation to check before dispatch.

## Independent evaluation

The [evaluation model](../decisions/proposed/architecture/2026-12-13-evaluation-model.en.md) focuses on task quality. A Plan fixes the task, case purposes, repetitions, versions, variables and rules. Each Trial has one ExecutionSpec. The local Executor runs the task in an isolated copy, seals evidence from the SessionTurn and deliverables, and cleans up. Evaluation checks the ExecutionResult against sealed evidence and validates each Evaluator verdict before it saves an Assessment.

A Comparison aligns verdicts or directly compares anonymous deliverables in a blind review. Pair by case and repetition number. Aggregate within each case first, then weight cases equally when they share a scoring scale. Report coverage gaps separately. Outcome measures quality, Behavior explains the process, and Efficiency measures resource use. Reassessment and comparison can reuse verified material. Single and batch runs share progress, cancellation, and checkpoint management and can run independently of Improvement.

## One improvement round

[An Exploration](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md) pursues one goal and can span several cases. Improvement freezes the edit scope, behavior to preserve, evaluation requirements, available lessons, strategy, and budget. The baseline references the original and its evaluation evidence throughout. The current version starts at the original. Each round has three nodes.

1. **Propose.** Strategy suggests a batch based on history and budget. Improvement checks scope and reserves budget. A Proposer or the current session submits a Proposal with a hypothesis, supporting evidence, change, and verification method. Workspace registers the exact revision.
2. **Execute.** Evaluation assembles revisions in isolated copies using the host's native layout. It runs the task with matching inputs, models, tools, and permissions and saves traces and deliverables.
3. **Evaluate.** Evaluation runs deterministic checks, then independent review or blind comparison as needed. It assesses loading, behavior changes, and output quality separately and determines eligibility for comparison.

Targeted verification can eliminate candidates. After full verification, Improvement checks gains against the baseline, mandatory criteria, and protected behavior before considering a replacement for the current version. It commits one Selection per round. The proposal cites inspiration. The revision records parents whose content it merged. A new composition requires independent verification in the next round.

Selection only updates the current version within the exploration. Improvement decides separately whether to continue. After the final selection is sealed, an authorized Reflector can draft lessons for Workspace to store. Reuse requires user confirmation and an applicability check.

## Runs, storage, and recovery

[Local Storage](../decisions/proposed/architecture/2026-12-13-workspace-storage.en.md) isolates each project. Each module uses its own ports. Case, Suite, and Lesson files define current content. Snapshots freeze run inputs. `workspace.db` records bindings, assembly fingerprints, progress, consumption, evidence references, and approvals. Edited lessons require fresh approval.

EvaluationRun, SuiteRun, and Exploration each persist RunState. Parents reserve by stage and settle increases in child usage. Parallel time counts once. Pausing freezes the balance. Interruption stops dispatch and bounds cleanup. On resume, Runtime verifies the binding fingerprint and rebuilds the scope. Business modules acquire a lease, verify authorization and frozen conditions, and fill only gaps. Changed conditions preserve history and require a separate plan or exploration. Queries and subscriptions never replay work.

Record the operation ID and input fingerprint before cross-module calls. The owner publishes material, commits records, and returns a reference. The caller saves it before advancing its checkpoint. Recover results by the original ID after interruption.

## Source layout and dependencies

`runtime/` uses interfaces for external capabilities. Storage implements local file access, transactions and leases.

```text
runtime/
protocol/
plugins/
  workspace/      inspection/   evaluation/    improvement/
  hosts/          inspectors/   storage/
  executors/      evaluators/   renderers/
  strategies/     proposers/    reflectors/
apps/
  cli/
plugin/skills/wombat/
benchmarks/workbuddy/
```

The portable contracts live in `protocol/`. The entry validates complete host requests and responses. Plugins use operation parameters and individual object contracts, validating stored records separately. Runtime imports only the shared error and run state. Improvement stores the improvement budget and validation scope. Evaluation keeps only their fingerprint in the baseline plan. The entry verifies the link and attaches the improvement plan.

Each core plugin exposes public interfaces through `index.ts`. Code in `services/` calls rules in `domain/` and uses narrow interfaces in `ports/`. Capability plugins implement these ports. Plugins use public contracts and cannot import each other’s implementations or read each other’s storage directly.

Only Runtime composition code and each plugin's `plugin.ts` registration entry may reference Cordis. Only the composition root knows the full set of plugins. Domain models, business services, public protocols, and persistent records remain independent of Cordis. See the [delivery workflow](workflow.en.md) for development checks.

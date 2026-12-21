# Wombat architecture

[中文](architecture.md) | English

Wombat is a framework for improving a workspace’s Harness. Core plugins define domain contracts and combine capabilities. Capability plugins supply implementations. The local TypeScript monolith follows the [core plugin decision](../decisions/proposed/architecture/2026-12-13-core-plugins.en.md). See [Workspace](../../plugins/workspace/README.md) for asset and write rules.

## Core modules and dependency direction

The arrows show current dependencies on public services.

```text
Improvement → Evaluation → Workspace
Improvement → Workspace
```

| Core plugin | Decisions | Records |
|---|---|---|
| Workspace | Which assets are effective and which revision can be applied or undone | Harness, HarnessAsset, Revision, Task, Case, Suite, Fixture, Lesson, Receipt |
| Evaluation | Manages evaluation runs and trials, verifies evidence and checks comparability | Plan, Trial, Assessment, Comparison, evidence and progress |
| Improvement | Manage explorations and attempts, check authorization, budget and results, seal and return results | Exploration, Attempt and optional Selection |

Workspace reads selected tasks through the source Agent plugin. Each plugin owns its records. The entry passes references for the source to verify. Reassessment preserves prior verdicts.

## Composition by task

The [CLI](../decisions/proposed/architecture/2026-12-17-cli-only.en.md) is the only public interface. Named commands select internal [operations](../decisions/proposed/architecture/2026-12-13-host-operations.en.md). The CLI connects steps by reference and produces text and structured summaries from the same result. Plugins declare effects. Runtime binds handlers and limits capabilities. Business modules check scope on each call. Apply and undo require explicit calls.

| Task | Core plugins | Capabilities bound as needed |
|---|---|---|
| Read configuration | Workspace | Agent plugin, Storage |
| Check or recheck | Workspace | Rules, Agent plugin, Storage |
| Review, apply, undo | Workspace | Storage, locking and controlled file operations. The entry obtains independent comparison evidence for the exact revision as needed. Workspace checks permissions and the cumulative diff or undo receipt. |
| Query status or generate reports | Read services of the record owners | Storage |
| Rescore archived evidence | Evaluation | Storage, Scorer and a review Agent if needed |
| Verify triggers, compare versions or run suites | Workspace and Evaluation | Bind the Evaluator and Scorers as needed |
| Run an improvement | Workspace and Improvement, plus Evaluation as needed | Select Rules or Harness². Bind checks, execution and review as needed |

The CLI summarizes committed results. External benchmarks score independently after selection is sealed. Proposers cannot see judge results.

## Runtime and plugins

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) uses Cordis for composition. A Binding fixes the plugin, behavior revision and effective settings.

[Plugin packages](../decisions/proposed/architecture/2026-12-19-plugin-packages.en.md) separate responsibilities that evolve independently and need replacement or distinct dependencies. Components within a package activate on demand.

Register components with `ctx.use` per request. Cordis activates and releases services by dependency. Dispatch when the required Fibers are ready. Child scopes reuse services and isolate sessions, processes and copies. RunContext carries cancellation, deadlines, progress and budget.

### Choosing Agents and models

Agent plugins declare availability, models, Harness, trace and session capabilities. The executing Agent is the default target. Evaluation fixes the interaction procedure and revision, executing Agent, model, effort and speed for Harness comparisons. Improvement selects its own Agent and model or accepts proposals, compositions or reflections from the current conversation.

Runtime defines Session and StructuredCall and verifies each role’s AgentSelection. It prevents silent substitutions. Improvement and review use separate read-only sessions. Codex places fixed built-in rules before task data. The current conversation can reuse instructions by digest. Task data and evidence travel separately.

Each Agent plugin interprets its native configuration for static checks. Workspace uses these facts to organize [assets and dependencies](../decisions/proposed/architecture/2026-12-13-harness-assets.en.md). Revisions fix edits and dependencies. Evaluation records assembly, loading and outcomes separately.

## Static checks and rule-based repair

[Rules](../decisions/proposed/architecture/2026-12-14-rule-based-improvement.en.md) uses `check` to read Workspace facts and record coverage and findings. `read` retrieves the stored result. `recheck` collects fresh evidence. None requires an exploration or model. As an Improver, Rules proposes deterministic repairs and rechecks isolated revisions. Harness² can request checks as needed. For trials with static prerequisites, Evaluation verifies evidence supplied by the caller before execution.

The [proposed Diagnosis plugin](../decisions/proposed/architecture/2026-12-21-diagnosis-plugin.en.md) reads evidence from Workspace and takes over checks, queries and rechecks. Improvement can request these services as needed. The [application service](../decisions/proposed/architecture/2026-12-21-diagnosis-analysis.en.md) coordinates static analysis, trace modeling, behavioral analysis, attribution and flaw consolidation. Rules retains the repair method.

## Independent evaluation

The [Evaluator](../decisions/proposed/architecture/2026-12-19-evaluation-boundaries.en.md) designs the experiment and specifies sampling, pairing, scoring and review rules. Evaluation checks user constraints, capabilities and budget and freezes the [Plan](../decisions/proposed/architecture/2026-12-13-evaluation-model.en.md). List unknowns separately. [Local](../decisions/proposed/architecture/2026-12-19-execution-environment.en.md) discovers approved tools. Only `WOMBAT_TOOLS` can override paths. Codex checks native isolation. DSH can delegate commands to the environment.

The [trial runner](../decisions/proposed/architecture/2026-12-19-evaluation-trial-lifecycle.en.md) in Evaluation stages an isolated copy. Only this component can open a writable session. The runner submits the unchanged task once. The Agent controls its native tool loop. Evaluation passes frozen session components separately from task files. Codex and DSH install roles and Hooks in isolation. Local supplies the command sandbox. Each Agent returns native completion evidence bound to the component hashes. The runner closes the session and seals evidence. The environment provider releases the copy. Skill probes use native discovery and separate read-only sessions.

The standard Scorer package binds deterministic checks, content grading and blind comparison independently by version and need. The standard Evaluator reduces repetitions within each case and weights comparable cases equally. Evaluation checks coverage, deltas and conclusions against the samples and records an Assessment or Comparison. Reassessment reuses evidence. Report gaps separately. Measure quality, behavior and efficiency separately. Single and batch runs share progress, cancellation and checkpoints.

## Improvement runs and methods

[Improvement](../decisions/proposed/architecture/2026-12-14-improvement-contract.en.md) freezes the goal, edit scope, protected behaviors, feedback, verification requirements, budget and Improvement Harness per exploration. Each Attempt links an approach to its revision and evidence.

One Improver organizes attempts using its configuration, checkpoints and annotations. Improvement records attempts and role calls separately. It verifies ownership, budget and verification requirements. Queries need no method plugin. On request, Improvement aggregates new usage by role.

Under the proposal, Harness² consults built-in operators using defect evidence. Rules keeps its unique deterministic repairs.

All three [Harness²](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md) modes support joint proposals across eight components. Paths after the goal specify the scope. If omitted, Workspace performs read-only discovery and Harness² suggests a list. Improvement freezes it after caller confirmation. Mode determines exploration depth. The CLI ships role templates and domain prompts. Improvement freezes their identifiers and fingerprints. The executing Agent cannot see them.

- **Suggest** uses authorized materials for a proposal in one direction (Propose). Workspace registers the candidate revision. No baseline is required. Behavior remains unverified.
- **Quick** probes one revision in isolation against a baseline. Evaluation returns trial evidence and deterministic checks. Model grading is off by default.
- **Full** uses K independent baselines. Invariant and domain proposals run in parallel, followed by probes. Compose uses diffs, traces and outputs to merge, adopt or keep. Run a fresh trial of the resolved revision. Sequential steps inherit the previous composition and history. In parallel, K composers share 2K candidate results.

Improvement indexes materials and removes duplicates per role. Runtime provides access on demand. Proposals can use real task traces. Changing modes starts a linked exploration. Improvement checks the entire revision and proposal inputs. Evaluation verifies trial comparability before filling gaps.

Only Full selects composition outputs. For multiple outputs, Evaluation requests a blind comparison from a Scorer using public checks. Improvement verifies and seals the Selection and delivers references to the originals and their origin. External grading uses the originals. Independent evaluation and authorized reflection preserve the selection. Writes require separate review and authorization.

## Runs, storage, and recovery

[Local Storage](../decisions/proposed/architecture/2026-12-13-workspace-storage.en.md) isolates each project. Each module uses its own ports. Case, Suite, and Lesson files define current content. Snapshots freeze run inputs. `workspace.db` records bindings, assembly fingerprints, progress, consumption, evidence references, and scope. Confirm edited lessons again.

EvaluationRun, SuiteRun, and Exploration each persist RunState. Parents reserve by stage and settle increases in child usage. Parallel time counts once. Pausing freezes the balance. Interruption stops dispatch and bounds cleanup. On resume, Runtime verifies the binding fingerprint and rebuilds the scope. Business modules acquire a lease, verify authorization and frozen conditions, and fill only gaps. Changed conditions preserve history and require a separate plan or exploration. Queries and subscriptions never replay work.

Record the operation ID and input fingerprint before cross-module calls. The owner publishes material, commits records, and returns a reference. The caller saves it before advancing its checkpoint. Recover results by the original ID after interruption.

## Source layout and dependencies

`runtime/` accesses external capabilities through interfaces. Storage implements file access, transactions and leases. The plugin packages decision above lists the contents of `plugins/`.

```text
runtime/
protocol/
packages/
  agent-support/
plugins/
apps/cli/
```

`packages/` holds internal libraries. Workspace Skills remain assets to improve.

`protocol/` defines portable contracts. The entry validates complete requests and responses. Plugins validate parameters, objects and stored records. Runtime imports only common errors and run state. Evaluation owns the scope of independent evaluations. Improvement owns its budget. The baseline plan stores only the improvement plan fingerprint. The entry checks it before attaching the improvement plan.

Each core plugin exposes public interfaces through `index.ts`. Code in `services/` calls rules in `domain/` and uses narrow interfaces in `ports/`. Capability plugins implement these ports. Plugins use public contracts and cannot import each other’s implementations or read each other’s storage directly.

Only Runtime composition and each plugin’s `plugin.ts` can import Cordis. Only CLI composition knows the complete built-in set. It selects implementations from declared requirements. Domain models, services, public contracts and persisted records stay independent of Cordis. See the [delivery workflow](workflow.en.md) for checks.

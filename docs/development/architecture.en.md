# Wombat architecture

[中文](architecture.md) | English

Wombat compares the quality of work on the same task before and after a Harness change. The comparison helps users choose which version to keep in their workspace. Wombat is a modular TypeScript monolith. This overview brings together the agreed architecture, responsibilities, dependencies, and data flow. Decision records explain tradeoffs and acceptance criteria.

The current Engine connects to host adapters through ports. Cordis composition and interchangeable loop orchestration strategies still await implementation. See the [engine reference](../reference/engine.en.md) for supported operations and limits.

## Modules and dependency direction

| Module | Responsibility |
|---|---|
| `protocol/` | Owns public request and response contracts, generated types, schemas and validators, errors and shared display messages. Its runtime code has no package or Node dependencies. |
| `engine/` | Coordinates checks, candidate revisions, writes and Skill evaluations. Hosts and infrastructure provide native observations, local storage, workspace locking and subprocess handling. |
| `cli/` | Owns help, input limits, JSON, exit status and installation commands. It uses public engine and protocol entries. |
| `plugin/` | Ships one main Skill that guides checks, evaluation and review, then initiates authorized operations. |

The application layer exchanges public commands and stable references with Check, Change, Evaluation, and Lesson. It provides Check with a candidate creation callback, provides Change with a Check evidence lookup, and supplies Evaluation with the exact candidate revision and host capabilities. Lesson checks sources and component fingerprints. The application provides exact lesson revisions to proposal sessions and evaluation plans. The domains use host ports and shared infrastructure. Codex native observations and the static layouts for Codex, Claude Code and DSH live under the host adapters.

Static checks, review, and application can run independently. The application starts the improvement loop only when it needs to compare alternatives on a task. A selection recommends a revision. Writing to the workspace requires separate authorization.

## How an improvement request flows

| Layer | Input | Output |
|---|---|---|
| Entry and session | Task, goals, constraints, and authorization from the CLI or [main user Skill](plugin.en.md) | The [domain Agent runtime](../decisions/proposed/architecture/2026-12-12-wombat-agent-runtime.en.md) checks actions and arguments, sends requests to the application, and shows progress and changes that need approval. |
| Loop core | Frozen plan, verified evidence, remaining budget, and orchestration advice | The core prepares materials for each role, reserves budget, advances the three nodes, and saves checkpoints. Only the core can commit the round selection and update `current`. |
| Orchestration and capability plugins | Read-only context from the core through ports | The orchestrator suggests the next batch or a stop. Capability plugins propose, execute, review, compare, or reflect. Host plugins provide native capabilities for the requested operation. |
| Domains and infrastructure | Commands and stable references from the application | Domains check revisions, verdicts, selection eligibility, and lesson sources. Infrastructure isolates trials and manages evidence, locks, and subprocesses. |

### Composition and hosts

At the request boundary, the Engine uses Cordis Core to register built-in plugins, inject dependencies, and manage lifetimes. The core and domains depend only on typed ports. Plugins cannot dispatch other plugins directly or grant themselves permission to execute, grade, or write. Only composition and registration code uses Cordis APIs.

Each host is a plugin that can provide static interpretation, native discovery, Skill verification, task execution, or review. The Engine binds the target host and checks the capabilities that the operation requires. For example, a host with only static interpretation can check configuration. A trial request reports the missing capability before any model call and preserves the selected host and model. See [Cordis and host plugins](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) for composition rules.

### One improvement round

The plan freezes the task, inputs, acceptance rules, execution conditions, and eligible lessons. Execution and evaluation of the original version establish a fixed baseline. Initially, `current` points to the original. The orchestrator may suggest sequential repairs or parallel general and domain-specific proposals from the same version.

1. **Propose** uses authorized access to completed attempts, full traces, and deliverables to produce a hypothesis and a candidate diff. Proposers cannot see other proposals in the same batch.
2. **Execute** assembles the exact revision in an isolated copy using the host's native layout. Each version runs the task with the same execution model, tools, and permissions. Execution preserves load evidence, traces, and deliverables.
3. **Evaluate** runs deterministic checks first, then independent review or blind comparison as needed. It assesses Harness loading, changes in behavior, and improvements in output quality separately.

Each candidate contributes one attempt to `history`. When all results arrive, the core selects once from the baseline, current version, and eligible revisions across rounds. It records the reasons. A later round can combine complementary changes and run execution and evaluation again. A new hypothesis and the remaining budget guide the decision to continue. See the [improvement loop decision](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md).

### State, recovery, and writes

Parallel trials in one request share round, session, and time limits. They isolate mutable state. On completion or interruption, the Engine saves the plan, plugin versions, configuration fingerprint, host and model bindings, budget spent, and evidence references. It waits for pending operations to settle and releases resources. On resume, it rebuilds the scope, checks the checkpoint, and completes only unfinished steps. Changed bindings require a new plan and preserve the old records.

Local Wombat storage holds check evidence, revisions, evaluation reports, receipts, reflections, and lessons. After final selection, reflection can draw on selected and rejected versions to draft lessons. Later tasks can use a lesson only after user confirmation and an applicability check. See [review isolation and lesson feedback](../decisions/proposed/architecture/2026-12-12-harness-rsi-orchestration-and-reflection.en.md) for role visibility and lesson sources.

After the user approves application, Change verifies the target revision and file preconditions before writing. Undo checks the receipt against the current file to protect later edits. See the [RSI framework design](../decisions/proposed/architecture/2026-12-11-harness-rsi-framework-design.en.md) for evaluation and lesson contracts and the [delivery workflow](workflow.en.md) for source and delivery checks.

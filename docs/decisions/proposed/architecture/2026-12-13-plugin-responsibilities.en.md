# Decision note: Plugin responsibilities and composition by operation

[中文](2026-12-13-plugin-responsibilities.md) | English

Status: proposed

## Problem

Replacing the execution adapter for one Agent can leave static inspection using old layout rules in shared code. If reading results requires an executor, removing an Agent can prevent users from opening reports. If the loop always requests two parallel proposals before composing them, replacing the strategy cannot change how exploration works. These cases show where responsibilities must change independently.

## Proposal

Keep the dependencies and record ownership of the [four core plugins](2026-12-13-core-plugins.en.md). Follow the composition and lifetime rules for [Cordis and Agent plugins](2026-12-13-cordis-host-plugins.en.md). This decision specifies which implementations register independently. It replaces the provision in the [evaluation model](2026-12-13-evaluation-model.en.md) that assigns Executor directly to the Agent plugin. Trial identity, isolation, authorization and evidence requirements still apply.

### When to split

Separate a plugin when it owns a business decision and state, needs a replaceable implementation, can be enabled independently or has its own resource lifetime. Identify the consumer, the smallest interface it needs and the operations that must remain available without the plugin. Keep algorithm steps, data structures and helpers inside their owner when only these details vary.

Directories group responsibilities. Each independently selectable implementation registers as a Cordis plugin. Several plugins can share a source package. The trusted entry selects implementations. Consumers declare dependencies. Use native Cordis registration, injection and disposal. Do not add another registry, dependency resolver or lifecycle manager.

### Core and capability plugins

| Category | Registration and responsibility |
|---|---|
| Workspace | Manages Harness assets, Tasks, Cases, Suites, Lessons and revisions. Provides read-only facts and enforces authorization for writes and undo. |
| [Inspection](2026-12-13-inspection.en.md) | Plans checks, runs rule groups, stores coverage, findings and repair suggestions, and performs rechecks. |
| Evaluation | Freezes plans, schedules trials and reviews, checks evidence, determines comparability and records assessments and comparisons. Can run independently. |
| Improvement | Owns the [Propose, Execute, Evaluate loop](2026-12-13-harness-improvement-loop.en.md), budget, dispatch, eligibility, selection, reselection, stopping and recovery. The loop stays inside this plugin. |
| Agents | Register one adapter per Agent product. Expose availability, model discovery, Harness interpretation, trace access and sessions under the [Runtime contract](2026-12-13-cordis-host-plugins.en.md). |
| Inspectors | Register [rule groups](2026-12-09-harness-rule-catalog.en.md) for instructions, Skills, Hooks and permissions. Each group applies its rules to read-only facts. Individual rules stay in the group. |
| Executors | The isolated execution plugin prepares a copy from the frozen specification, calls the selected Agent plugin and returns actual conditions, traces and deliverables. Evaluation owns the verdict. |
| Evaluators | Register deterministic checks, content grading and blind review separately. Each sees only authorized evidence. Evaluation sets the order, required checks and aggregation method. |
| Strategies | Register sequential improvement and parallel exploration with composition separately. A strategy uses the frozen goal, visible history, current revision and remaining budget to suggest the next batch or a stop and explain why. |
| Proposers | Creation, repair, simplification and composition share one proposal contract. Apply the same material limits and output checks to current and isolated sessions. |
| Reflectors | Optional and independent. Draft lessons from authorized evidence after selection is sealed. Workspace manages confirmation and eligibility for reuse. |
| Storage | Local storage manages files, the database, transactions, locks, leases and evidence files. Each record owner gets a restricted port. |
| Renderers | Select by output format. The offline HTML renderer receives only a verified, read-only report model. It cannot start trials or apply revisions. |

### Target Agent and role selection

The target Agent is the product whose performance the user wants to improve. Its plugin interprets native instruction locations, lookup order, Hook paths and Skill layouts. Workspace collects facts separately for each target and retains their origin. Shared parsers must not branch on product names. The Agent that receives the request can differ from the target.

| Role | Who resolves the selection | Required capabilities and limits |
|---|---|---|
| Execution | Evaluation freezes the executing Agent and model in the Plan. By default the executing Agent is the target, so users select it once. | Executor prepares an isolated copy in the target layout. A Harness comparison uses the same executing Agent, model and settings on both sides. |
| Improvement | Improvement selects its own Agent and model or accepts proposals from the current conversation. | Proposer and Reflector read only approved material. When another product proposes a revision, the target Agent still determines the rules. |
| Review | Evaluation resolves a separate selection when assessment needs a model. Users can accept the default. | Evaluator reads only approved review materials. Deterministic checks require no review model. |

For each role, use explicit choices first, then its configured defaults. If the execution product is unspecified, use the explicit target or, in its absence, the verified current Agent. An unspecified role can use the execution settings on the same product. When switching products, select a model and settings from the new product. When switching models, verify effort and speed again. Ask the user to resolve ambiguity. Preview the effective settings for each role. Neither improvement nor review can change execution conditions. If an explicit target differs from the executing Agent, request a correction before the trial.

Agent plugins implement native protocols and tool restrictions. Runtime enforces cancellation, deadlines and call limits. Each role defines its prompts, inputs and output checks. Implementations can share parsing and retry logic. Authorization and budget limits apply to every retry. Proposers and reflectors require no trial or grading privileges.

### Session isolation for improvement and execution

The improver analyzes authorized traces, deliverables and assessments to propose revisions. It can submit proposals through the main Skill in the current conversation or use an isolated read-only session directly. The executing Agent receives only the task, inputs and Harness for this execution. The reviewer receives its own approved evidence. Business plugins determine goals, materials and permissions. The Agent plugin implements the [Runtime session contract](2026-12-13-cordis-host-plugins.en.md). Keep conversations separate even when all three roles use the same product and model.

Cordis injects Agent capabilities separately into Improvement and Executor. Improvement verifies and freezes its own read-only binding for isolated proposals. It checks the binding again on resume. Reflection has read access only to approved materials. A proposal or reflection from the current conversation needs no new session. Executor can request sessions only from the selected executing Agent. Evaluation can check execution conditions and arrange read-only reviews. Its client and execution context do not pass session providers to consumers.

Keep Executor as an independent plugin. Evaluation selects repetitions, variants, pairs and assessment rules. It creates one ExecutionSpec per execution with the task, frozen inputs and Harness, Agent and model bindings, environment constraints and output paths to collect. The execution context supplies the remaining time, cancellation signal and scoped storage access. Keep grading rules, candidate identity, prior answers and proposed improvements out of the execution session.

The local Executor verifies and prepares an isolated copy, sends the task through the selected Session, and collects the response, trace, deliverables and usage in an ExecutionResult. Close the session and release temporary directories on success, interruption or failure. Mark partial evidence as incomplete. Evaluation associates the result with a Trial and requests assessment from an Evaluator. The improver and reviewer bypass Executor. Skill discovery and read observations use optional native capabilities. Executor still opens separate sessions for activation probes.

### Exploration and selection

The strategy specifies the proposal method, starting revision and evidence references. It can suggest combining verified candidates. Improvement checks the proposal source, eligibility and budget before dispatch. Proposer creates the combined proposal, Workspace registers a new revision and Evaluation verifies it independently. Strategies cannot choose winners, skip required checks or write targets. A failed combination cannot replace the selected revision.

### Composition by operation

Plugins declare the capabilities that each operation needs. The CLI maps these requirements to Cordis components and passes references and verification results. Improvement selects the strategy. Inspectors own rules. Evaluation owns scoring and suite summaries. Workspace prepares a version-bound application request. The Renderer receives display data through the report model in the protocol. Presentation code cannot infer eligibility or apply a change.

Start with the smallest set of ports for the operation. A core plugin can expose read services independently of execution services. Status queries and reports read only committed results from their owners. Reports also need a Renderer and an authorized output port. Rescoring archived evidence requires only the relevant assessment capabilities. Only new trials require an Executor. Block only the operations that require a missing capability. Never switch Agents or models silently.

On resume, check the fingerprint of the bindings selected for the original operation. Preserve roles, behavior revisions, effective configuration and significant order. Queries do not recreate the execution environment. See [Wombat architecture](../../../development/architecture.en.md) for composition by task.

## Alternatives considered

- **One plugin per source package.** The directory structure is simple, but static inspection, execution and different review methods must start and stop together. Independent registration requires explicit ports and selection rules.
- **Register each step or rule separately.** This makes individual steps easy to replace but adds bindings to check during composition and recovery. Keep shared code inside rule groups, the proposal contract and local storage.
- **Put execution inside Evaluation.** This removes one binding but couples changes in isolation to scheduling and assessment. An independent plugin lets us replace the Agent and execution environment separately. The first implementation runs locally.
- **Each Agent plugin implements a complete isolated trial.** This simplifies the first integration. A separate Executor lets products share input validation and isolation rules. It requires a clear boundary between native calls and trial evidence.

## Acceptance criteria

1. Add an Agent that supports only static inspection through its implementation and trusted declaration. Inspect the same directory with two Agents and verify each layout and precedence. An unsupported trial preserves the candidate with zero model calls and target writes.
2. Remove the executing Agent, Executor, Strategy and Proposer. Users can still query committed evaluation and exploration results and generate offline reports. Deterministic rescoring starts no model and creates no trial.
3. Replace one rule group and one assessment method separately. Unrelated operations retain their fingerprints. Changing the selected assessment order or role binding blocks continuation under the old plan. History remains readable.
4. Switch between sequential and parallel composition strategies for the same goal and budget without editing the core loop. Verify combinations in separate trials and retain the previous winner on regression. Reject attempts to force a winner or exceed the budget.
5. Select different Agents or models for the three roles, then share one Agent between two roles. Verify separate sessions, materials, bindings and usage. Without approval, skip reflection. Unconfirmed drafts cannot guide later work.
6. Cancel an execution after a partial write. Verify that the session and temporary copy close, the evidence remains marked partial and no verdict claims success. Run a proposal and a review without Executor.
7. Reject imports from Evaluation in the Agent plugin. Even on the same Agent, check read-only access for proposals and isolated write access for execution separately. A change to the proposal binding must block exploration recovery and leave independent evaluation bindings intact.

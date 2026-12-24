# Decision note: Plugin responsibilities and composition by operation

[中文](2026-12-13-plugin-responsibilities.md) | English

Status: proposed

## Problem

After an Agent change, shared code can still apply old layout rules. If reading results depends on the executor, removing the Agent can break reports. A scheduler with fixed batches prevents strategies from switching between sequential and parallel exploration. These risks guide plugin boundaries.

## Proposal

The [single CLI decision](../product/2026-12-24-single-cli.en.md) removes the separate Native frontend. Business responsibilities and execution isolation remain. Conflicting proposals and acceptance criteria below no longer apply.

The later [Diagnosis plugin decision](2026-12-21-diagnosis-plugin.en.md) transfers static checks, queries and rechecks from Rules to Diagnosis. Rules remains an Improver. The split criteria still apply.

Keep the dependencies and record ownership of the [core plugins](2026-12-13-core-plugins.en.md). Follow the composition and lifetime rules for [Cordis and Agent plugins](2026-12-13-cordis-host-plugins.en.md). This decision originally separated Executor from the Agent. The [trial lifecycle decision](2026-12-19-evaluation-trial-lifecycle.en.md) supersedes that registration. Isolation, authorization and evidence requirements still apply.

### When to split

Require four conditions for a separate package. It owns a distinct responsibility. It has a concrete replacement need or a separate dependency boundary. It can evolve independently. Unrelated operations survive its removal. Identify the consumer, minimum interface, replacement procedure and surviving operations before the split.

Interfaces limit access. Capabilities that need separate activation, injection or disposal can use distinct Cordis components in one [plugin package](2026-12-19-plugin-packages.en.md). Keep algorithm steps and helpers inside their owner. Consumers declare dependencies. The trusted entry selects implementations. Use native Cordis registration, injection and disposal. Do not add a registry, dependency resolver or lifecycle manager.

### Supply capabilities on demand

Follow the [shared CLI contract](2026-12-22-native-cli.en.md). Business plugins choose the applicable mechanisms below. They receive goals, materials, permissions and execution conditions. Business rules do not branch on frontend names.

| Capability | Mechanism | Consumer |
|---|---|---|
| Business operations | The owner declares [named operations](2026-12-13-host-operations.en.md), inputs, outputs and effects in TypeScript. Inject narrow interfaces on demand | Each frontend maps its own operations. Internal services stay private by default |
| Professional guidance | Business plugins maintain Markdown. The build assembles [scenario guides](2026-12-22-skill-references.en.md) | The Skill loads guides on demand |
| Role tasks | Plugins derive instructions and material views from frozen inputs for independent calls or [host handoffs](2026-12-22-host-native.en.md) | Authorized role executors |
| Result verification | Plugins use the same type checks, evidence rules and deterministic calculations for both paths | The record owner decides whether to accept and commit |

Plugins need only the applicable capabilities. Rules and deterministic scoring need no role tasks. Direct drafting by the host needs no Environment binding. Agent Support retains general utilities. Runtime manages calls, scopes and cancellation. No separate prompt plugin, subagent scheduler or workflow registry is required.

### Core and capability plugins

| Category | Registration and responsibility |
|---|---|
| Workspace | Manages Harness assets, Tasks, Cases, Suites, Lessons and revisions. Provides read-only facts and enforces authorization for writes and undo. |
| Diagnosis | Owns static checks, history analysis, evidence queries and rechecks. No improvement run is required. |
| Evaluation | Freezes plans under the [evaluation methods decision](2026-12-19-evaluation-methods.en.md). Manages runs and trials, dispatches execution and scoring, checks evidence and comparability, and commits assessments and comparisons. Can run independently. |
| Improvement | Manage Exploration and Attempt under the [minimal contract](2026-12-14-improvement-contract.en.md). Freeze the goal, check access and the CLI run budget, dispatch work, stop, resume, seal and return results. |
| Agents | Register one adapter per Agent product. Expose availability, model discovery, Harness interpretation, trace access and sessions under the [Runtime contract](2026-12-13-cordis-host-plugins.en.md). |
| Environments | The [execution environment](2026-12-19-execution-environment.en.md) provider discovers and reuses approved local tools, isolates each trial according to its binding and supplies scoped file and command operations. |
| Evaluator | Designs experiments, specifies scoring and review conditions, summarizes verified results and proposes conclusions. Cannot dispatch work. |
| Scorer | Reads authorized evidence and returns verdicts or preferences with reasons. Under the [evaluation boundaries](2026-12-19-evaluation-boundaries.en.md), register deterministic checks, content grading and blind comparison separately in the standard scoring package. |
| Improver | Each method provides one implementation. [Rules](2026-12-14-rule-based-improvement.en.md) selects a unique repair from a diagnostic finding. Harness² iterates on execution feedback. Both organize attempts through restricted operations and return results. |
| Storage | Local storage manages files, the database, transactions, locks, leases and evidence files. Each record owner gets a restricted port. |

### Capabilities that stay with their owners

The [user CLI](../../implemented/architecture/2026-12-22-cli-plugin.en.md) owns command interaction. [Maintenance](2026-12-22-maintenance-plugin.en.md) handles installation maintenance. Keep the following capabilities with their existing owners until the stated need arises and the split criteria are met. Do not add placeholder directories, registries or interfaces.

| Capability | Owner and limits | When to reconsider |
|---|---|---|
| RuleSet | Diagnosis applies versioned rules to authorized facts and stores evidence, findings and rechecks. Individual rules return judgments and reasons only. They cannot repair or write. | If a second standard needs independent selection or replacement, Diagnosis defines the rule inputs and judgment interface. Keep historical queries available if the selected set is missing. Never substitute another standard. |
| Exporter | The CLI owns text and JSON. Snapshots in the [offline review proposal](../product/2026-11-20-harness-improvement.en.md#run-review) can use only authorized, committed results. | If formats need separate dependencies or replacement, the caller supplies the snapshot and output destination. The exporter cannot reassess, execute tasks or publish. Queries remain available without it. |
| Lesson | Workspace owns content, revisions and confirmation. Evaluation supplies trial evidence. Improvement supplies reflection references. Business services verify references. The interface passes choices only. | Reconsider a core plugin if extraction, review, validation and reuse need independent governance. Identify a single record owner and preserve ordinary asset reads and independent evaluations. |
| ArtifactReader | Evaluation determines the permitted materials and purpose. The [execution environment](2026-12-19-execution-environment.en.md) isolates tool calls. Follow the [reuse rules](2026-12-19-plugin-packages.en.md) to extract traceable content. Scorers grade it. | If readers need independent replacement or format dependencies need isolation, Evaluation defines the reading interface. One package can support several formats. Original evidence remains available without an optional reader. |

Keep Runtime, contracts, localization utilities and common permission and budget checks outside replaceable business policies. Keep diagnosis stages, Harness² roles and [repair operators](2026-12-21-repair-operators.en.md) inside their plugins. Agents own native history access. Evaluation owns human review.

### Target Agent and role selection

The target Agent is the product whose performance the user wants to improve. Its plugin interprets native instruction locations, lookup order, Hook paths and Skill layouts. Workspace collects facts separately for each target and retains their origin. Shared parsers must not branch on product names. The Agent that receives the request can differ from the target.

| Role | Who resolves the selection | Required capabilities and limits |
|---|---|---|
| Execution | Evaluation freezes the executing Agent and model in the Plan. By default the executing Agent is the target, so users select it once. | The trial runner in Evaluation prepares an isolated copy in the target layout. A Harness comparison uses the same executing Agent, model and settings on both sides. |
| Improvement role | Improvement selects its own Agent and model. It can accept proposals, compositions or reflections from the current conversation. | Proposer, Composer and Reflector read only approved materials. Cross-product changes follow the target Agent’s rules. |
| Review | Evaluation resolves a separate selection when assessment needs a model. Users can accept the default. | Scorer reads only approved review materials. Deterministic checks require no review model. |

For each role, use explicit choices first, then its configured defaults. If the execution product is unspecified, use the explicit target or, in its absence, the verified current Agent. An unspecified role can use the execution settings on the same product. When switching products, select a model and settings from the new product. When switching models, verify effort and speed again. Ask the user to resolve ambiguity. Preview the effective settings for each role. Neither improvement nor review can change execution conditions. If an explicit target differs from the executing Agent, request a correction before the trial.

Agent plugins implement native protocols and tool restrictions. Runtime enforces cancellation, deadlines and call limits. Each role defines its prompts, inputs and output checks. Implementations can share parsing and retry logic. Each retry needs authorization. The run budget also limits CLI retries. Proposers, composers and reflectors require no trial or grading privileges.

### Session isolation for improvement and execution

The improver analyzes authorized traces, deliverables and assessments to propose revisions. It can submit proposals, compositions or reflections through the CLI from the authorized current conversation or use an isolated read-only session directly. The executing Agent receives only the task, inputs and Harness for this execution. The reviewer receives its own approved evidence. Business plugins determine goals, materials and permissions. The Agent plugin implements the [Runtime session contract](2026-12-13-cordis-host-plugins.en.md). Keep conversations separate even when all three roles use the same product and model.

Cordis injects Agent capabilities separately into Improvement and the trial runner in Evaluation. Improvement verifies and freezes its own read-only binding for isolated proposals and compositions. It checks the binding again on resume. Reflection has read access only to approved materials. A proposal, composition or reflection from the current conversation needs no new session. The runner can request sessions only from the selected executing Agent. Evaluation can check execution conditions and arrange read-only reviews. Its client and execution context do not pass session providers to consumers.

Evaluation checks and freezes the repetitions, variants, pairs and assessment rules specified by the Evaluator. It creates one internal ExecutionSpec per execution with the task, frozen inputs and Harness, Agent and model bindings, EnvironmentBinding and output paths to collect. The execution context supplies the remaining time, cancellation signal and scoped storage access. Keep grading rules, candidate identity, prior answers and proposed improvements out of the execution session.

Evaluation binds task execution and Skill probes separately. Only this runner can open writable trial sessions through the Agent plugin and submit frozen tasks in assigned copies. [Host collaboration](2026-12-23-native-execution.en.md) checks Agent CLI permission separately. Skill probes use native discovery and separate read-only sessions. Improvement and review sessions do not require the runner. See [execution environments](2026-12-19-execution-environment.en.md) for instance and evidence handling.

### Improvement methods and roles

Under the [method contract](2026-12-14-improvement-contract.en.md), Cordis injects one Improver into Improvement and supplies restricted Agent capabilities as needed. Roles inside a method retain distinct interfaces, prompts, material views and output checks. A role can change Agent or model independently of the method. Deterministic methods can run without a model.

[Harness²](2026-12-13-harness-improvement-loop.en.md) implements Proposer, Composer and the optional Reflector internally. These roles require no separate registration. Probe requests trials from Evaluation through a restricted interface. The method defines selection rules. Evaluation handles blind comparison. Improvement verifies and seals the Selection. Consider a shared plugin only when different methods need to replace the same capability independently.

### Composition by operation

Plugins declare the capabilities that each operation needs. Under the [CLI plugin decision](../../implemented/architecture/2026-12-22-cli-plugin.en.md), the application host maps these requirements to Cordis components. The CLI passes references and verification results. The selected Improver owns the exploration strategy. Diagnosis owns check rules. Scorer owns individual judgments. Evaluator owns experiment design and suite summaries. Workspace prepares a version-bound application request. Presentation code cannot infer eligibility or apply a change.

Start with the smallest set of ports for the operation. A core plugin can expose read services independently of execution services. Status queries and reports read only committed results from their owners. Rescoring archived evidence uses the required Scorers and review capabilities. Bind the Evaluator for a new summary. Only new task trials require writable sessions. Block only the operations that require a missing capability. Never switch Agents or models silently.

On resume, check the fingerprint of the bindings selected for the original operation. Preserve roles, behavior revisions, effective configuration and significant order. Queries do not recreate the execution environment. See [Wombat architecture](../../../development/architecture.en.md) for composition by task.

## Alternatives considered

- **One plugin per source package.** We valued a simple directory layout but expected static checks, execution and review to start and stop together. The later decision separates package boundaries from component lifetimes and retains explicit ports and selection rules for each implementation.
- **Register each role, step or rule separately.** This eases replacement but adds bindings to check during assembly and recovery. Methods differ in when they propose, compose or reflect and what they return. Internal roles retain independently testable contracts. Rule groups and local storage also share implementations within their plugins.
- **Manage trials in Evaluation.** Isolation and trial execution originally shared an implementation. We chose a separate Executor because an environment change could affect scheduling and assessment. The separate Environment package removed that dependency.
- **Each Agent plugin implements a complete isolated trial.** This simplifies the first integration. Central trial management lets products share input validation and isolation rules. It requires a clear boundary between native calls and trial evidence.

## Acceptance criteria

1. Add an Agent that supports only static checks through its implementation and trusted declaration. Inspect the same directory with two Agents and verify each layout and precedence. An unsupported trial preserves the candidate with zero model calls and target writes.
2. Remove the executing Agent, trial runner and Improver. Users can still query committed evaluation and exploration results and read CLI summaries. Deterministic rescoring starts no model and creates no trial.
3. Replace one rule group and one assessment method separately. Unrelated operations retain their fingerprints. Changing the selected assessment order or role binding blocks continuation under the old plan. History remains readable.
4. Register Harness² and its required capabilities. Switch between sequential and parallel strategies without registering roles separately. Stop before model calls if required session capabilities are missing. Verify fresh composition trials, temporary regressions and selection of earlier compositions. Reject attempts to bypass selection or exceed the budget.
5. Select different Agents or models for the three roles, then share one Agent between two roles. Verify separate sessions, materials, bindings and usage. Without approval, skip reflection. Unconfirmed drafts cannot guide later work.
6. Cancel an execution after a partial write. Verify that the session and temporary copy close, the evidence remains marked partial and no verdict claims success. Run a proposal and a review without the trial runner.
7. Reject imports from Evaluation in the Agent plugin. Even on the same Agent, check read-only access for proposals and isolated write access for execution separately. A change to the proposal binding must block exploration recovery and leave independent evaluation bindings intact.

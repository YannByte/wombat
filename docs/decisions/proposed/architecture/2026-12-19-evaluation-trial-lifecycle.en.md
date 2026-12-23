# Decision note: Evaluation manages each trial

[中文](2026-12-19-evaluation-trial-lifecycle.md) | English

Status: proposed

## Problem

The [plugin responsibilities decision](2026-12-13-plugin-responsibilities.en.md) registered Executor separately so that the Agent and isolation environment could change independently. [Environment](2026-12-19-execution-environment.en.md) now provides isolation. Switching between Codex and DSH or changing the environment provider leaves the trial procedure unchanged. Evaluation still creates and verifies each Trial while Executor prepares the copy and collects evidence. Developers must trace cancellation and recovery across both packages.

## Proposal

Remove the separate Executor plugin. Evaluation manages each trial from identity allocation to record commit. This decision supersedes only the separate registration, the [package entry](2026-12-19-plugin-packages.en.md) and ownership of the execution port. Keep the [evaluation model](2026-12-13-evaluation-model.en.md) rules for identity, authorization, isolation and evidence. CLI users still select the executing Agent. They can select an Agent and model separately for execution, improvement and review.

Evaluation controls trial identity, authorization and commit. Under the [evaluation boundaries](2026-12-19-evaluation-boundaries.en.md), Scorer assesses evidence separately. Improvement requests trials through public Evaluation services. The session and budget procedure below applies to authorized Agent CLI trials from either interface. [Native executor selection](2026-12-23-native-execution.en.md) excludes host collaboration from this budget. [Native trials](2026-12-23-native-trials.en.md) retain the same input and evidence requirements.

### CLI task trial

1. Evaluation checks the interaction procedure, Agent and environment against the design and freezes conditions in the Plan. Single tasks, Suites and Probes share an internal trial runner. Before dispatch, Evaluation checks authorization, reserves budget and assigns a Trial ID. The internal ExecutionSpec contains only the task, frozen inputs and Harness, execution bindings and output paths.
2. The trial runner requests an isolated environment in a child scope, verifies its fingerprint and stages the snapshots. Only this component can open a writable trial session. The Agent uses a restricted SessionEnvironment. Exclude grading rules, reference answers, candidate identity, proposal rationale and records from the other side.
3. The runner submits the unchanged frozen task once. The Agent manages native interaction and returns a SessionTurn for each turn. The runner closes the session, collects deliverables, traces and usage, and seals evidence through Storage. Capture any required live state before release. The environment provider releases the instance. The runner uses the scope to ensure one release per instance. If preparation stops before handoff, the provider cleans up its resources.
4. Evaluation checks the actual conditions and evidence in the internal ExecutionResult and commits the Trial. On failure or cancellation, retain available materials and identify gaps. If sealing fails, release resources and prohibit a pass. Assessment follows the Plan separately. Probe skips model grading by default.

### Grant capabilities by operation

A separate component in Evaluation manages Skill probes. It receives only native discovery and read-only session access. Isolated copies distinguish discovery, explicit invocation, natural activation and false activation. Queries and reports read committed records. Reassessment uses authorized evidence and a Scorer under the frozen rules. It requires no execution session. Report missing evidence as unconfirmed. Never rerun the task silently.

During implementation, remove `plugins/executors/`, `@wombat/executor-isolated`, its separate registration and the public Executor port. Keep execution specifications and results inside Evaluation. The application host selects components separately for task execution, Skill probes, deterministic checks and model review. Keep `--executor-agent`, `--executor-model` and other options for the executing Agent. Remove dependencies, composition entries and forwarding paths for the old plugin.

## Alternatives considered

- **Keep a separate plugin.** It permits independent replacement of the trial procedure, but only Evaluation uses it. Cordis components in one package can start independently with restricted dependencies. Moving the procedure inside Evaluation means future replacements require changes there.
- **Move execution into Runtime.** This reuses scopes but makes Runtime depend on Harness snapshots, Trial identity and evidence rules.
- **Let each Agent manage trials.** This keeps native calls together but duplicates snapshot checks, evidence collection and recovery across products.

## Acceptance criteria

1. After package removal, replace the Agent and the environment provider separately. Verify that single tasks, Suites and Probes share one trial procedure. Execution model settings must leave improvement settings unchanged. Report missing capabilities before opening a session.
2. Probe Skills with only native discovery and read-only session access. Remove the trial runner and verify that queries, reports and reassessment of complete evidence still work. Verify that read-only components cannot request writable sessions.
3. Run two isolated CLI trials. Interrupt one during staging, during the session and during sealing in separate tests. Check available evidence, session closure, instance release and budget settlement. The other trial must continue.
4. After an interrupted review, reuse the committed Trial and finish only pending assessments. If execution must repeat, assign a new Trial ID and keep the original record. Error retries do not increase the planned sample count. Reassessment consumes no execution slots.

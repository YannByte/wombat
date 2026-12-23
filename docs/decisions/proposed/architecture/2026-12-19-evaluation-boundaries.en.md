# Decision note: Simplify evaluation plugins and native task execution

[中文](2026-12-19-evaluation-boundaries.md) | English

Status: proposed

## Problem

The executing Agent already controls its tool loop. The Native Solver forwards the frozen task to a session but requires separate registration, binding and version checks. The three built-in scoring capabilities require different permissions. Separate packages have not simplified composition. The framework repeats default experiment design rules when checking another method, yet it can accept a total that reverses the change shown by the cases.

## Proposal

This decision supersedes the separate Solver in [evaluation methods](2026-12-19-evaluation-methods.en.md) and the three built-in scoring packages in [plugin packages](2026-12-19-plugin-packages.en.md). Keep replaceable methods, authorization per operation and separate checks for execution and scoring. Apply the [plugin boundaries](2026-12-13-plugin-responsibilities.en.md).

### How the three packages work together

| Package | Decisions | Handoff |
|---|---|---|
| `evaluation/` | Checks user constraints, permissions, capabilities and the CLI run budget. Freezes plans and manages trials, evidence, recovery and results. | Gives the method the question and authorized samples. Gives scoring components limited evidence views. Only Evaluation can authorize dispatch and commit records. The host manages subagents. The Agent plugin manages independent sessions. |
| `evaluators/standard/` | Designs sampling, pairing, repetitions, scoring and review conditions. Defines metrics, thresholds and aggregation rules. | Returns declarations and proposed conclusions to the framework. Has no session, storage or dispatch access. |
| `scorers/standard/` | Uses deterministic checks, content grading or blind comparison to produce verdicts, preferences, reasons, evidence locations and gaps. | Returns individual results to the framework. Cannot start trials, order reviews, aggregate experiments or select a delivery. |

Evaluation declares the capabilities an operation needs. The application host maps these requirements to trusted implementations for Cordis to compose. Evaluation defines a narrow interface for each scoring capability. Each component declares its own dependencies, behavior revision and effective settings. Bind only the required components. Do not inject placeholder implementations. Deterministic checks require no model. For independent model scoring, content grading and blind comparison use separate read-only sessions. Stop before dispatch if a required capability is missing.

### Planning, execution and reuse

The Evaluator supplies defaults for settings the user leaves open. Evaluation checks specified versions, permitted variables, mandatory requirements and the CLI run budget. It does not repeat the standard method’s default design. The method declares review conditions. The framework checks the evidence to decide whether those conditions hold.

Remove `solvers/native/`, the separate Solver port and its registration. In the CLI, the [trial runner](2026-12-19-evaluation-trial-lifecycle.en.md) submits the unchanged task once through the bound session. The Agent manages native reasoning and tool calls. Interaction procedure, behavior revision and effective settings remain execution conditions. A procedure change requires fresh trials. A scoring change requires checks on sealed evidence. A new aggregation rule can reuse eligible verdicts.

In [upstream Harness²](../../REFERENCES.md), a rollout calls `BenchmarkAdapter.execute()` to run the task. The improvement loop reads traces and deliverables. In Wombat, [Harness²](2026-12-13-harness-improvement-loop.en.md) requests Evaluation trials through Improvement. It has no direct dependency on scoring implementations. Probe uses only deterministic checks by default. Compare multiple eligible composition outputs anonymously. Reference a sole eligible output directly. Improvement verifies and seals the Selection. External benchmarks grade independently.

### Result verification

The method declares reduction rules and computes proposed values. The framework checks results against frozen rules and verified samples. Agreement between the returned numbers alone is insufficient. Check case versions, repetition numbers, missing pairs and known regressions. Verify both values and the delta for each case. Then check the total delta against complete, comparable cases with the same purpose and metric. The standard method weights cases equally. Distinguish missing values from zero. Withhold conclusions that lack evidence.

### Host review and evidence

The host can suggest cases, criteria and revisions and query or interpret existing results. Evaluation exposes planning, execution, status, evidence queries and reassessment. The Evaluator supplies sampling, pairing, scoring and review conditions. For content grading or blind comparison, the Scorer prepares a limited material view, instructions and response constraints. It checks verdicts, citations and reasons. For [host handoffs](2026-12-22-host-native.en.md), Evaluation retains control of material authorization and verifies independence, anonymity and comparability. Deterministic checks run directly.

Distinguish host observations, collaborative reviews, static checks, independent trials and comparable experiments. A reviewer who inherited corrections or answers can only offer a collaborative opinion. Exclude reviews with unverified anonymity from blind results. Record gaps when required independent evidence is missing. Use separate executors and fresh contexts for [formal Native trials](2026-12-23-native-trials.en.md) and independent semantic reviews under [executor selection](2026-12-23-native-execution.en.md). Trial executors can write only to the assigned copy. Reviewers have read-only access. Reassessment of sealed material never reruns tasks.

## Alternatives considered

- A separate Solver allows independent interaction procedures. Only one native submission procedure exists. Reconsider a package when another procedure needs independent replacement.
- Separate scoring packages constrain imports through package dependencies. A shared package requires narrow interfaces and component tests to enforce independence. A domain scorer can still qualify for a separate package.
- Putting all methods in Evaluation couples experiment design to scheduling and recovery. Keeping a separate Evaluator requires verification of its designs and conclusions.

## Acceptance criteria

1. Remove the Solver and the three former scoring packages, including forwarding entries. Use the same runner for tasks, Suites and Probes. Verify one unchanged submission, evidence sealing and cleanup after cancellation or failure.
2. Change a method’s default repetition count. Accept an authorized design but reject changes to an explicit user limit. Without execution capabilities, reassess, summarize and query existing evidence.
3. Remove content grading and blind comparison separately. Unrelated operations and fingerprints stay unchanged. Deterministic checks open no review session. Never substitute for a missing required component.
4. Use one complete case with baseline 1 and candidate 0. Accept a delta of −1 and reject a total of +1. Alter both case values to make the delta internally consistent. Reject it against the original samples. Missing pairs cannot hide known regressions.
5. Verify that Harness² skips blind review for one eligible composition output and compares only anonymous deliveries for multiple outputs. Resuming an interrupted review must not repeat a trial.
6. Submit reviews with inherited answers, unknown anonymity and fabricated citations. Exclude the first two from independent blind reviews and reject the third. Reassessment starts no new trials.

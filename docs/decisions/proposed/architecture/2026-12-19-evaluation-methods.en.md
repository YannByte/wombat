# Decision note: Separate evaluation management, methods, solving and scoring

[中文](2026-12-19-evaluation-methods.md) | English

Status: proposed

## Problem

The same monthly reports can show whether a Harness change improves quality and whether all three repetitions meet the requirements. Both questions can use the same deliverables and criterion verdicts. Adding follow-up questions to a single prompt changes the conditions under which the Agent works. The framework must distinguish a new summary from a new assessment or a new trial.

## Proposal

Keep the four objects in the [evaluation model](2026-12-13-evaluation-model.en.md) and the lifecycle in the [trial decision](2026-12-19-evaluation-trial-lifecycle.en.md). This decision supersedes the earlier choice to omit Solver and the use of Evaluator for individual scoring implementations in [plugin responsibilities](2026-12-13-plugin-responsibilities.en.md). The decision to remove the separate Executor still applies.

| Owner | Inputs and results | Authority |
|---|---|---|
| Evaluation framework | Accepts a task, Case or Suite and the authorized scope. Checks and freezes the Plan, manages the run and each Trial, and commits Assessments and Comparisons. | Controls dispatch, budget, cancellation, recovery and evidence checks. Only the framework can confirm comparability, accept verdicts and publish conclusions. |
| Evaluator method plugin | Designs the experiment from the goal and case requirements. Specifies variables, pairing, repetitions, scoring and review rules. Uses verified results and gaps to compute metrics and propose a conclusion. | Only declares rules and computes results. It cannot call a Solver, Scorer, model or store directly, relax requirements or extend access. |
| Solver | Receives the task and session access for one Trial. Directs interaction with the executing Agent and returns responses and observations. | Cannot change bindings, create environments, read grading materials, start extra trials or commit evidence. |
| Scorer | Checks authorized evidence against criteria or compares anonymous deliverables directly. Returns verdicts or preferences, optional scores, reasons, evidence locations and gaps. | Read-only. Model grading uses a separate review session. It cannot rerun tasks, order a review, aggregate experiments or select a delivery. |

### From request to conclusion

1. **Design.** The Evaluator converts the question into an experiment design. Evaluation checks scope, capabilities and budget. It freezes the required implementations, behavior revisions and effective settings in the Plan. Results cannot change the sample set or thresholds during a run.
2. **Solve.** Evaluation creates a Trial for one execution of one version, stages the copy and gives the Solver a bound session. The Native Solver submits the task. The Agent controls its native reasoning and tool loop. The trial runner ensures session closure, evidence sealing and environment release. Multiple turns still belong to one Trial.
3. **Score.** Evaluation calls the Scorer under the frozen rules and checks evidence, identity and coverage. It requests follow-up or independent review only when the specified conditions hold. Keep initial verdicts hidden from independent reviewers. Count one final verdict per criterion and retain all review records.
4. **Aggregate.** Evaluation checks pairs by case version and repetition number. It supplies valid results and gaps to the Evaluator. The Evaluator reduces repetitions within each case before computing metrics across cases. Evaluation checks mandatory requirements, regressions, comparability and coverage before saving the Comparison. Report missing grades separately from actual zeros.

### Capability selection and reuse

Start with the Standard Evaluator and Native Solver. Configure the same method for regression, Harness comparisons, model comparisons, stability and efficiency. Keep reducers and metrics inside the method. Separate Scorers provide deterministic checks, content grading and blind comparison. Register each implementation under the [plugin package decision](2026-12-19-plugin-packages.en.md). By default, users only need to select the executing Agent and model.

| Request | Permitted reuse |
|---|---|
| Change only aggregation | Verify the samples and criterion verdicts against the new Plan. Reference their original versions in a new Comparison. No model call is necessary. |
| Change the Scorer or criteria | Check the original Trial conditions and evidence coverage under a new Plan. Reassess both sides under the same new rules and keep earlier verdicts. Report missing evidence. |
| Change the Solver or interaction settings | Execution conditions change. Schedule new Trials under a new Plan. Fix the Solver and its settings on both sides of a Harness comparison. |
| Resume interrupted work | Reuse committed references and finish only incomplete stages. Interrupted scoring cannot trigger solving. Error retries do not add samples. |

A [Harness²](2026-12-13-harness-improvement-loop.en.md) Probe can request just execution evidence and deterministic checks. It skips model grading by default. For selection, Evaluation can call a blind Scorer directly without scoring each deliverable first. The Improver proposes a delivery. Improvement checks and seals the Selection. External benchmarks score it independently after sealing.

## Alternatives considered

- **Fix all methods inside Evaluation.** This simplifies initial composition but ties new experiment designs to scheduling and recovery. Separate methods require checks on method versions and plans.
- **Let the method run and score tasks directly.** This simplifies custom workflows but makes each method handle permissions, duplicate charges and evidence recovery.
- **Use native sessions alone.** This is simple for a single prompt. A Solver adds an adapter but lets us fix or replace the interaction procedure while preserving the Agent’s native loop.

## Acceptance criteria

1. Fix the Agent, model, Solver and environment. Run the original and revised versions three times each on two cases. With no reuse, expect twelve Trials. Interrupt and resume scoring once. Verify the execution count stays fixed and scoring costs are separate.
2. Use the same verdicts to compute mean pass rate and the proportion of cases that pass every repetition. Verify that neither execution nor scoring repeats. Remove a required pair. Report the gap and known failures and withhold confirmation of overall improvement.
3. Reject reuse of execution conditions after a Solver change. With only a Scorer change, reassess if the original evidence is sufficient. Verify that the method cannot dispatch work, the Solver cannot see answer keys and the Scorer cannot write to the trial copy.
4. Remove the Solver and executing Agent and reassess archived evidence. Remove model Scorers and run deterministic checks. Remove all three plugin types and read committed results. Report missing required implementations before dispatch. Never substitute one silently.

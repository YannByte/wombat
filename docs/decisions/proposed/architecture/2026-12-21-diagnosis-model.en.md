# Decision Note: Explain one execution with Diagnosis and group shared defects with Flaw

[中文](2026-12-21-diagnosis-model.md) | English

Status: proposed

## Problem

In two release tasks, tests failed at the project root and then passed in `app/`. In one task, the loaded Skill specified the wrong directory. In the other, the script at the root was broken. Grouping by command sequence would combine two problems. Checking only the final result would miss both detours.

[Harness diagnosis](../product/2026-11-20-harness-improvement.en.md#diagnosis) must explain why an execution differed from expectations and identify tasks affected by the same defect. Execution evidence, explanations and conclusions across tasks can change at different times. When counterexamples emerge, we must be able to correct the grouping and retain the basis for the original decision.

## Proposal

### Explain each execution before grouping common defects

Record one `Diagnosis` per supported deviation. Its required `BehaviorSignal` value describes the expectation, actual result and relevant steps. Attribution is optional. Show the observation and gaps when the cause is unknown. An unknown outcome alone is a coverage gap, not evidence of a deviation.

A `Diagnosis` references the execution and evidence locations. It distinguishes candidate and selected steps, the cause of this failure and the underlying Harness design flaw. Save supporting evidence, counterexamples and unknowns with the conclusion. One execution can have multiple diagnoses. Count rewordings of the same deviation once. The [analysis decision](2026-12-21-diagnosis-analysis.en.md) defines model outputs and validation.

A `Flaw` groups diagnoses with a common root cause within one `DiagnosisRun`. Save its identifier, common mechanism, implicated layers, representative diagnosis references and grouping evidence with the run. Consumers locate the original result by run and flaw ID. A new run may regroup the records without changing historical reports. This requires no separate flaw versions, split history or cross-run identity.

Local screening can group observations by symptom. Combine diagnoses only when evidence supports a common mechanism under compatible conditions. The same command, error or responsibility only identifies candidates for review. A diagnosis can stand alone. Count distinct tasks to report recurrence and list retries separately. Parsing the same source again, reassessing it or running controlled trials cannot increase the count of affected real tasks.

A verification target identifies the subject, suite and execution scope. Each call is one attempt. Count a retry only after a failure on the same target. A later success establishes recovery for that target alone. Other suites and task acceptance require separate evidence. A new failure after recovery starts a new sequence.

### Derive an evidence view from execution records

Following [HarnessFix in the design references](../../REFERENCES.md), derive HTIR from [execution records](2026-12-11-harness-rsi-framework-design.en.md) and verifiable [Harness assets](2026-12-13-harness-assets.en.md). Rebuild the view for the same source versions, evidence scope and analysis rule versions. Source owners keep the original records. Diagnosis does not require a second copy of the session. The [trace modeling decision](2026-12-21-trace-modeling.en.md) defines ExecutionTrace, the per-execution view. TraceEffect records interactions and state changes. TraceCoverage limits which conclusions each evidence dimension supports.

| Concept | Model and limits |
|---|---|
| TraceStep | An entity in the view. Group related events into a step. Keep event locations, action, execution status and observed external effects. Record command success separately from changes to artifacts. |
| TraceLink | A value object that connects two steps. Record order, data or context transfer, control conditions or artifact dependencies, with evidence. Order alone cannot establish causation. |
| ImplementationAnchor | A value object that links a step or relation to an asset version and location. Explain how the asset supplies input, executes an action or controls a transition. Distinguish direct observations from inferences. |
| Responsibility | Use [ETCLOVG](2026-12-21-etclovg.en.md) to separate check coverage, candidates and supported responsibilities. Allow multiple values or an empty set. Keep `HarnessAsset.layer` for the source layer. |

Without evidence of past loading, current settings can only guide investigation. A successful script exit still needs independent evidence of the expected effect. Report gaps when a source is missing, outside the permitted scope or has a different fingerprint. Never substitute the latest content for a historical version. Model analysis requires separate authorization for that use.

### Reuse existing records and handoffs

- Workspace owns real task materials. Evaluation owns trials and assessments. Both provide authorized evidence for read-only use. A historical task can inform a Case draft but cannot serve as a controlled baseline.
- The static analysis module in Diagnosis owns CheckResult and Finding. A diagnosis can reference a rule verdict. A static finding can stand alone, and a behavior diagnosis can exist without a static finding.
- After the user selects a flaw, [Improvement](2026-12-14-improvement-contract.en.md) freezes the goal, editable scope, protected behavior and verification requirements. The method references the flaw in that run and applicable changes under the [repair operator decision](2026-12-21-repair-operators.en.md). An Attempt references the actual candidate revision. A flaw reference grants no write permission.
- [Evaluation](2026-12-13-evaluation-model.en.md) uses comparable trials, assessments and comparisons to verify the target behavior and check for regressions. If the baseline does not reproduce the issue, the repair remains unverified. Attribution explains the effect of an edit. Reflection retains successes and failures. Each Lesson still needs separate confirmation.

The [Diagnosis plugin](2026-12-21-diagnosis-plugin.en.md) stores diagnoses, shared flaws and references to existing static checks in a `DiagnosisRun`. An `Issue` is a query view. Store the grouping, order and references in the run. Signals and issues need no independent stores.

## Alternatives considered

Combining observations, causes and flaws obscures distinct mechanisms behind similar symptoms. An independent defect lifecycle supports continuous tracking but requires cross-run identities, revisions and splits. Saving groups per run preserves proposal evidence. Comparisons across runs require a fresh check of that evidence.

## Acceptance criteria

1. Identify the different responsible steps and assets in the two release tasks. Add an independent task affected by the same Skill version. Group it only with the first task. Repeated scans and reassessments must preserve the affected task count.
2. Remove historical loading evidence or change a source fingerprint. Verify that the original diagnosis remains traceable and the new assessment reports gaps. Adjacent events, current files or command success alone cannot establish cause and effect.
3. Add a counterexample and regroup in a new run. The original run and flaw IDs must still resolve to the original judgment and evidence. Repeated symptoms do not automatically inherit a previous flaw.
4. Cover a Finding alone, a behavior diagnosis alone, a failed task and a successful task with a detour. Independent Check must not read history. Distinguish first-attempt success from recovery. Test failure to reproduce on the baseline, skipped verification and quality regressions. Diagnosis must never apply edits or confirm lessons automatically.

# Decision record: Four core objects for workspace evaluation

[中文](2026-12-13-evaluation-model.md) | English

Status: proposed

## Problem

The Agent delivered a monthly report, but the reviewer timed out. Generating another report wastes time and changes the material under review. Another trial skipped the expected Skill, reported correct totals, cited all sources, and used fewer tokens. Unless the task required that Skill, the trace alone cannot show a loss of quality.

Single checks, regression tests, and automatic improvement share four questions. What do we test? What happened? How well did the Agent complete the task? What changed from the baseline?

## Proposal

Start with task quality. Execution records facts, assessment interprets one trial and comparison measures change. Each can run independently of Improvement. Under the [separation of exploration and final verification](2026-12-14-exploration-and-final-verification.en.md), a completed trial can supply evidence immediately. Invoke model grading only when the plan requires it. See the [references](../../REFERENCES.md) for Inspect AI, LangSmith, τ²-bench and Harness².

### Four core objects

| Object | What it records | Relationships |
|---|---|---|
| Evaluation plan (Plan) | The question, task and input snapshot, versions under test, execution conditions, assessment rules, and budget. For comparisons, specify allowed differences, references, and repetitions. | Schedule new trials or reference eligible trials. A frozen plan is immutable. |
| Trial | One actual execution of a version, possibly over several turns. Record actual conditions, status, timing, usage, errors, and references to the complete observable trace and deliverables. | Each execution has its own identity. Multiple assessments or comparisons can cite one trial. |
| Assessment | Verdicts for one trial under fixed rules, with evidence references, reasons, reviewer sources, and optional scores. Track review status and overhead separately. | Each reassessment creates a separately addressable version linked to the trial and rule version. Human review records the reviewer, reason, and superseded verdict. Preserve history. |
| Comparison | Subjects, comparability, quality and efficiency changes, regressions, evidence gaps, and optional preferences. | A comparison by criterion cites exact Assessment versions. Direct blind comparison cites trials and anonymous material. Earlier comparisons retain their original references after reassessment. |

A Trial can have no model verdict. Several Assessments or Comparisons can cite it. A deliberate new execution of identical content creates a new Trial. Recovery retrieves committed results and fills gaps. Reassessment and direct blind comparison need no repeat execution. For criterion comparisons pin both assessment versions.

The plan references specific versions of a task or case, inputs, and Harness from Workspace. Execution conditions include the executing Agent, model, reasoning effort, speed, permissions, and dependencies. Assessment rules include reviewer methods, versions, thresholds, and evidence requirements. Check these groups separately to determine whether a different review method can reuse the deliverables.

Run management handles progress, cancellation, retries and recovery. Batches maintain checkpoints by case. A plan can compare several versions. Run records do not determine domain object identity.

### Evaluation by purpose

| Purpose | Inputs and results | Limits |
|---|---|---|
| Exploration probe | Improvement submits a frozen plan, exact revision and allowance through the public service. Evaluation runs the ExecutionSpec in isolation. It returns a Trial reference, actual assembly, loading evidence, trace, outputs, usage, deterministic checks and gaps. | Probes of candidates and compositions share this contract. Evaluation needs no proposal direction or composition rationale. No automatic grading, follow-up, dispute review or semantic baseline comparison. Unknown loading cannot prove activation. |
| Blind selection | Receive authorized trials and public checks. Verify the task and frozen conditions. An independent Selector compares anonymous deliverables and cites the decisive evidence. | Compare the pool once without prior grades. Evaluation seals the Comparison before resolving the mapping. Improvement owns the Selection. |
| Final verification | Compare the fixed original and selected revision under the agreed targeted and full checks. Report criteria, coverage, regressions and uncertainty. | Verify only that revision. Winning one delivery cannot establish sustained gains. Evaluation cannot recommend revisions or authorize writes. |
| Standalone evaluation | Check one result, compare versions, reassess or run a Suite on request. | Requires no exploration or selection. Identical evidence and rules give identical deterministic verdicts. |

### How final verification works

1. **Set the scope.** Before improvement, fix the original, cases, repetition numbers, protected behavior, thresholds and review conditions. Bind the selected revision after sealing. Keep the K exploratory baseline samples distinct from verification repetitions. Isolate holdouts from proposals and selection.

2. **Run targeted checks if planned.** Check the agreed subset first. A confirmed mandatory failure or preservation regression can end verification early. Passing the subset permits further checks only. Full verification reuses only authorized matching samples and fills missing repetition numbers. Exploration samples cannot serve as independent holdouts.

3. **Complete the comparison.** Use grading, evidence follow-up, preservation dispute review, blind quality comparison and repeated cases as needed here or in standalone evaluation. Independent review checks only the dispute without repeating the trial. Report results under the pairing and aggregation rules below.

4. **Return evidence.** Passing requires all mandatory checks, no preservation regression, complete comparable coverage and at least one qualifying gain with no other target regression. Pruning can target efficiency while protecting quality. Means, preferences and savings cannot offset a mandatory failure. Retain known failures. Report mismatches, missing evidence and insufficient budget without claiming success.

### Freeze cases and repetitions

The Plan selects Case versions and assigns their purposes for this task. A monthly report can be a target when improving analysis and a safeguard when pruning instructions. Treat a single task as one case without requiring the user to save it first.

| Purpose | Role in this plan |
|---|---|
| Improve `improve` | Specify the outcome, measure, and minimum gain. Harness pruning can also target efficiency. |
| Preserve `preserve` | Specify the capability to protect and the variation allowed. By default, allow no regression. |
| Observe `observe` | Record changes and gaps for analysis only. Exclude them from selection. |

The plan assigns purpose to each case. Criteria still specify mandatory status individually. A target case can also protect requirements such as accurate totals. A case with mandatory or preservation checks that affect selection cannot serve solely as an observation. Targeted verification covers a planned subset of cases or repetition numbers. Full verification covers all agreed requirements.

Before execution, freeze each case’s repetition count, primary metric and direction, aggregation methods, thresholds, required evidence, timeout verdicts, and conditions for infrastructure retries. Suggested counts per version are 1 for quick checks, 3 for routine improvement, and 5 for stability checks. Adjust for budget before freezing. Repetitions show typical performance and variation. Small samples cannot establish statistical significance.

### Three evaluation dimensions

| Dimension | Monthly report example | Interpretation |
|---|---|---|
| Outcome | Totals match the ledger, sources are complete, and the original ledger is unchanged. | Use deliverables, responses, or final environment state to assess task quality. |
| Behavior | Which instructions loaded, whether a Skill activated, and whether the Agent called the validation tool. | Explain the outcome. Only steps explicitly required in advance can determine task success. |
| Efficiency | Execution tokens, elapsed time, and tool calls. | Compare equivalent measurements. Track execution, improvement and internal review, and external judging separately. Missing usage is neither zero nor a basis for a delta. |

Specify the expectation, method, required evidence, improvement or preservation purpose, and mandatory status of each criterion separately. An observation can report a value alone. Record each verdict as passed (`passed`), failed (`failed`), unconfirmed (`unconfirmed`), or not applicable (`not_applicable`). A completed trial can fail if the required file is verifiably absent. Corrupt collection or a judge timeout indicates an evidence or assessment gap.

### Two capability interfaces

Evaluation checks commands, status, traces and artifacts against the execution receipt. Reviewers receive only the requested criteria, samples and evidence. Check counts, order, evidence type, citations and call identity before merging results. Duplicate call IDs, unauthorized verdicts or missing rows block updates. Apply the same checks on reassessment.

- **Executor** registers independently under the [plugin responsibilities decision](2026-12-13-plugin-responsibilities.en.md). It prepares an isolated copy from the specification, calls the selected Agent plugin to run the task, checks the actual installation and permissions, and returns an execution record. Keep authorized original material locally. Callers use references to read it on demand.
- **Evaluator** receives criteria and permitted evidence. It can assess one result or compare several directly. Implementations can use rules, models including vision models, Agents, human review, or benchmark adapters. Evaluation checks evidence, applies fixed rules, and aggregates results. Evidence extraction, comparison, and statistics need no separate plugin types.

### Grading records for standalone evaluation and final verification

Invoke a Grader only for content criteria in the plan. Each criterion has one final verdict per assessment and can retain multiple reviews. A counterexample can establish failure. Record unverified leads separately. Store source, call ID, proposed verdict, rationale, evidence locations and gaps. Locate each record by assessment version, criterion and call ID. If the plan permits follow-up for insufficient evidence, review only unresolved criteria without repeating the trial.

When a candidate fixes a target but the initial grade fails a previously passing mandatory preservation check, save the initial grade first. Use an independent session to review the disputed criterion. Under the frozen rules, supply both deliverables for the same case and repetition, necessary inputs, relevant traces and the disputed location. The reviewer checks the obligation, prior behavior and candidate change independently. The location is only a lead. Withhold the initial verdict and explanation under review. This review has an explicit reference. Anonymous preference comparison is separate.

After verifying the evidence, Evaluation records the final verdict, the review it relied on and its reason. Fail a confirmed regression. Pass only if evidence shows that the candidate still meets the requirement. Keep the verdict unconfirmed if required evidence is missing or the review is incomplete. An independent review addresses only the disputed criteria. Keep the original records for leads it does not address. Count the final verdict once per comparison. Authorized later calls can follow the assessment reference to each review and its evidence. Standalone evaluation uses the same rules without the improvement loop.

### How to compare

1. **Check conditions.** Pair by case version (task version for a single task) and repetition number. Hold the execution model fixed for Harness comparisons and the Harness fixed for model comparisons. Check inputs, actual execution conditions, and assessment rules. If conditions differ outside the planned variables, record the mismatch and withhold claims of improvement.
2. **Align verdicts or compare directly.** Match the same requirement. For binary criteria, a fix requires a change from fail to pass on a target. A change from pass to fail on a preservation criterion is a regression. For open-ended quality, compare anonymous deliverables directly without prior absolute scores. Seal preferences, reasons, and evidence before revealing identities. A preference or total score cannot override a failed requirement, a preservation regression, or missing required evidence.
3. **Count samples.** Each planned repetition contributes one sample. Only predefined infrastructure faults allow retries. A replacement execution retains the repetition number and creates a new Trial. Reassessment creates only a new Assessment. Count each side once per number and retain all attempts and costs. Include ordinary task failures and genuine zeros. Never retry until success or pick the best attempt. Apply the planned rule for task timeouts. Leave missing scores unscored.

### Aggregate repetitions and cases

Follow Inspect AI in combining repeated results for each sample before aggregating across samples. Use Anthropic’s distinction between occasional and consistent success. A Comparison retains criterion evidence, case conclusions, and the overall summary. Evaluation computes the statistics.

1. **Within a case.** By default, require all planned pairs for mandatory coverage. For each metric, calculate changes only from pairs with applicable criteria and valid evidence on both sides. List inapplicable criteria separately. Compute pass rates and numeric means separately for each side. Count blind wins, ties, and losses from the candidate’s perspective. Apply the planned preference rule. By default, more wins than losses indicate improvement and more losses indicate regression. Retain individual results, minimum scores, and error counts. Report any failure of a criterion that must pass every time.
2. **Classify change.** Use the direction and thresholds of each case’s primary metric. Record a qualifying gain as `improved`, a qualifying loss as `regressed`, and other changes as `unchanged`. Equal values or equal win and loss counts mean unchanged. Use `incomparable` for mismatched conditions and `unconfirmed` for missing required pairs or evidence. Even with gaps, show known failures, regressions, and descriptive results for valid pairs. Partial samples cannot establish an overall gain.
3. **Across cases.** Report planned and valid pairs, counts for all five conclusions and reasons for omissions by purpose. Weight cases equally when units, direction and scoring conventions match. Repetitions add no weight. Report incompatible measures and observations separately. Return coverage and evidence to the [improvement loop](2026-12-13-harness-improvement-loop.en.md) for final verification of the selected revision. Standalone evaluation can end here.

For example, monthly report scores change from 60, 80, 70 to 85, 90, 80. The mean rises from 70 to 85. With a passing score of 80, the pass rate rises from 1/3 to 3/3. If a second case on the same scale has one planned repetition with no change, the mean gain across cases is +7.5 points. If only one monthly report pair is valid, report coverage of 1/3 and mark the case unconfirmed.

External benchmarks use their own scoring and aggregation rules. Use external scores to measure delivery quality only after sealing the selection. Withhold hidden tests, answers and official scores from proposals, composition, selection, retries and lesson generation. Check judge status, retain genuine zeros and report scoring failures separately.

### Resume, rerun, and reassess

Check execution and review capabilities separately. Verify a read-only binding only when the plan needs that review. A replacement Executor leaves archived evidence available for reassessment. A changed review method or binding prevents reuse of the original rules. Evaluation reports regression results and evidence. Application still requires verification of the recommendation, current revision and approval.

Evaluation owns the budget of a standalone EvaluationRun or SuiteRun. For a run started by an exploration or suite, retain the parent reference, operation ID, and allowance. SuiteRun can allocate slots to cases. Each level manages only its immediate children. Return progress, result references, cumulative usage, and shortfalls under the [run contract](2026-12-13-core-plugins.en.md). Querying a child does not start its parent. Direct resume requires the entry point to verify the original parent’s active authorization, balance, and time limits. A child cannot dispatch independently while its parent is paused or after it ends.

Commit each trial, assessment, and comparison separately. Save parallel results without waiting for the entire batch. When waiting for human review, keep the Trial and outstanding criteria and release resources after pausing safely. Evaluation can finish even if every task fails. Report any coverage gaps when budget runs out.

| Operation | Identity and reuse |
|---|---|
| Resume | Continue the same run only from `paused` with the remaining budget. Fill only missing or invalid stages. If review stopped after a complete trial, resume review alone. If execution must repeat, preserve the old record and assign a new trial ID. |
| Rerun | After the original run ends, start another run of the same plan with a newly authorized budget. Each repeated execution creates a new Trial. Reuse only material permitted by the plan with verifiable conditions and evidence. |
| Reassess | Check the original trial, material fingerprints, authorization, and evidence coverage. If eligible, create only a new Assessment. If rules change, create a new plan that cites verifiable original trials. Reassess both sides for comparison. Changed execution conditions or insufficient evidence require a new trial for a valid result. |
| Compare again | Create a new Comparison from specified results. If another blind comparison is necessary, call only the review capability. Keep the original trials unchanged. |

The [core plugin decision](2026-12-13-core-plugins.en.md) defines service boundaries. This decision supersedes the placement of criterion results inside trials in the [earlier framework](2026-12-11-harness-rsi-framework-design.en.md). Keep execution facts, assessments, and comparisons separately. Evaluation results grant no write permission.

## Alternatives considered

- **Keep a single verdict set in each trial.** This simplifies the first read, but reassessment can overwrite history and break references from earlier comparisons. Independent results require versioned references.
- **Build a separate workflow for each evaluation type.** Local extensions are easy, but activation tests, regression tests, and improvement would duplicate execution and recovery logic. The shared model requires plugins to declare necessary material and supported review methods.

## Acceptance criteria

1. Without Improvement, verify a single result, compare a monthly report across three versions, and run a regression suite. Report missing required capabilities before invocation. Never silently switch Agents or models.
2. Exercise a multi-turn monthly report, incorrect totals, an unused optional Skill, an omitted mandatory step, and missing usage. Verify outcome, behavior, and efficiency separately.
3. Simulate a judge timeout, human review, changed rules, and artifact drift. Resume and reassessment preserve eligible trials without repeating execution. Previous verdicts and comparisons remain traceable. Reject reuse of invalid material.
4. Complete blind comparison without absolute scores. A preference cannot override a failed mandatory criterion. Condition drift prevents claims of improvement. The improver cannot read official scores before final selection.
5. Interrupt and resume a suite with repeated executions, execution errors, genuine zeros, and unscored items. Verify valid pairs, exclusions, separate usage totals, and sample counts.
6. Verify equal weighting for three monthly report pairs and one pair for another case. Remove two scores on one side and verify coverage and an unconfirmed result. Change a fixed condition other than the model and verify incomparability. List cases with different units separately.
7. Test pass rates, mandatory success on every repetition, mean scores, and blind wins, ties, and losses. Retries, reassessment, and recovery add no samples. Later success cannot overwrite an ordinary failure. An inapplicable criterion does not count as a pass.
8. Run three cases concurrently and interrupt after two commit while the third needs human review. Resume only the review without charging execution slots again. Test standalone runs, additional parent allocations, and rejection of direct child resume after parent termination.
9. Supply an initial grade with one verified regression and two additional leads. Have the independent review confirm the regression, overturn it or stop midway in separate tests. Locate each record independently. Verify that the review request omits the initial verdict and that unaddressed leads remain readable. Count only the final verdict once. Resume only unfinished review work. Reassess and verify that earlier references still resolve to their original records.
10. Probe the same revision as a candidate and as a composition. Verify distinct trials, matching execution conditions and zero grading calls. Recovery by operation ID adds no trial. Compare anonymous trials without assessment IDs. Reject leaked identities or invalid references. A failed comparison cannot trigger execution.
11. Verify only the winning revision. For ten cases with three repetitions per version, reuse three eligible candidate samples and run the remaining 27 on that side. Count baseline costs separately. Missing pairs prevent a recommendation. A gain in efficiency cannot offset a mandatory regression.

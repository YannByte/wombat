# Decision note: Measure workspace Harness improvements with WorkBuddy-Bench

[中文](2026-12-17-workbuddy-benchmark.md) | English

Status: proposed

## Problem

How much better is the delivery that the user receives from Wombat? Repeated attempts can also improve the result. Transfer to unseen tasks requires a separate experiment.

## Proposal

First measure the change in quality from the initial delivery to the selected delivery on the same task. For transfer, use the mean change on unseen tasks as the primary metric. Report trends for successive improvements separately.

### Responsibilities of the benchmark and the product

Maintain benchmark scripts, experiment configurations and instructions in `benchmarks/workbuddy/` in the Wombat repository. Run the tool on demand. It calls the released Wombat CLI and WorkBuddy-Bench separately. Wombat can build, install and run without the tool. Exclude the tool and its dedicated dependencies from product releases. See the [WorkBuddy-Bench references](../../REFERENCES.md) for the tasks, verifiers and scoring rules.

| Owner | Responsibility | Limit |
|---|---|---|
| Benchmark tool in this repository | Fix task splits, versions, budgets and execution order. Prepare isolated copies, schedule and resume work, and aggregate results. | Exchange cases, status, revisions and evidence references only through public interfaces. Never import product internals, read private storage or modify the real workspace. |
| Wombat | Create cases from public materials. Run the [improvement loop](../architecture/2026-12-13-harness-improvement-loop.en.md), seal the selection and return file references from the selected trial. | Keep benchmark plugins, scoring and task exceptions out of the product. Selection leaves workspace decisions to the user. |
| WorkBuddy-Bench | Execute the frozen comparison in the official environment. Use the rules or independent model judge that the dataset specifies. | Keep hidden tests, reference answers, private grading criteria and external scores from the execution Agent, the improvement Agent and internal reviewers. |

The improvement Agent can read complete authorized traces and deliverables by reference. The tool stores downloaded datasets, run manifests, raw evidence, scores and reports outside the repository, separately for each experiment. Start external grading only after sealing the selection. Never use scores to select a replacement, change prompts in the experiment or update lessons.

### Regression settings

Once [DSH execution](../architecture/2026-12-19-dsh-execution.en.md) passes integration checks, the following settings replace the earlier preference for Codex execution. The benchmark tool explicitly selects and verifies all three roles. Never let review default to the executing Agent. Product defaults stay unchanged. The tool uses evidence references from the CLI to retrieve deliverables, actions and final replies. It must not parse an Agent’s private sessions.

| Role | Preferred settings | Scope |
|---|---|---|
| Execution | DSH with `deepseek-account/deepseek-flash` for local sign-in or `deepseek-official/deepseek-flash` for an explicit gateway | Use the same frozen settings for the baseline, Retry, candidates and compositions in one experiment. |
| Improvement | Codex, GPT-6.3 Astra, high reasoning effort, Fast | Proposals, composition and authorized reflection. |
| Internal review | Codex, GPT-6.3 Astra, high reasoning effort, Fast | Use an independent read-only session for blind selection among multiple composition outputs. |

Keep Codex with GPT-6.1 Terra, medium reasoning effort and Fast as a separate execution control. Start a new experiment and establish a fresh baseline when the executing Agent, model route or DSH version changes. Never use historical Codex scores as the DSH baseline. WorkBuddy-Bench retains responsibility for external grading.

### Fixed conditions and comparisons

1. Record task IDs, input hashes, groups, repetitions, resource limits, Wombat version, benchmark commit, dataset, image, verifier and judge model versions before the experiment. Before P0, reserve separate, disjoint sets of unseen tasks for experiments B and C. Group similar workflows. Keep related variants on the same side of the split. Reserve tasks previously used for development, tuning or review for development only. Mark any gaps in isolation evidence.
2. Freeze each role’s Agent, version, model route and supported reasoning effort and service mode. Verify actual settings and isolation fingerprints. Stop the formal comparison if the environment cannot honor these settings. Use sequential Harness² with K set to 2 by default.
3. Save the original Harness H0. For A, freeze references to the initial and selected trials and check the file hashes. Report missing deliveries. For B and C, the experiment owner specifies the revision to install in an isolated copy and freeze as H1.
4. Start each independent execution in a new session with a clean copy. In B and C, randomize the order within each pair. Fix inputs, tools, permissions, execution model and budget per run. Record the revision hash and evidence of what the Agent loaded. Isolate user settings. Exclude earlier deliverables and private grading files. Submit only the requested deliverables.

### Three experiments

| Experiment | Material for improvement | External comparison |
|---|---|---|
| A Same-task delivery | Allow analysis of task T execution evidence. | Score the original files from the initial and selected trials under the same rules. Do not execute the task again after selection. |
| B Transfer to new tasks | Develop a reusable revision only on the improvement set for a similar workflow. | Compare H0 and a fixed H1 on the same unseen tasks. Transfer only applicable Harness assets. Exclude answers, prior deliverables and specific business data. |
| C Improve over time | Process disjoint batches in order. Carry adopted revisions and applicable confirmed lessons into later batches. | Save H0 and each subsequent version. Freeze all versions before testing them on one independent holdout set. Compare each version with H0 and its predecessor. |

Add a Retry group to measure the value of extra computation. In experiment A, Retry can execute H0 repeatedly and select a deliverable once by blind comparison. It cannot edit the Harness. Set the same total budget limit for Retry and Wombat in advance. Include proposals, trials, composition, selection, and delivery. Report final deliverable scores and actual use separately from the single-run comparison of H0 and H1. From P1, report the change in quality for each task relative to the initial delivery and the net change relative to Retry. If budgets differ in scope, make no claim about performance at equal cost.

### Scoring and diagnosis

For A, subtract the initial score from the selected score for each task. Average these differences with equal weights and multiply by 100 for percentage points. In B and C, use official normalized scores and full-pass criteria. Run each task three times per version. Average by task first, then average paired differences by scenario with equal task weights. Resample task pairs for a 95% confidence interval. Mark the interval unavailable when samples are insufficient. Report changes in full-pass rates and shares of improved, unchanged and regressed tasks.

Keep all scheduled tasks and original results. Apply official rules to execution failures and missing scores. List environment and grading faults separately. Report coverage and reasons for tasks that did not start or have no pair. Leave the experiment incomplete until these gaps close. On resume, perform only missing steps. After a grading fault, reuse the frozen deliverable where possible. Keep the original record. Never select the highest score across reruns.

Report separate token counts and durations for execution, improvement, internal review and external scoring. Mark missing usage as unknown. For successive improvements, also report Harness size, regressions at each step and cumulative improvement cost.

Run separate diagnostics only on the development set. After sealing, independently retest available proposals, compositions and selected revisions under matching conditions. Identify ineffective proposals, composition regressions and selection errors. Separate product faults, Agent behavior and benchmark environment problems. Start a new experiment after a fix and retain the earlier results.

## Alternatives considered

A product plugin would reduce integration code but tie the product to a dataset and its scoring method. A separate repository would simplify independent releases of the tool but require coordination across repositories when interfaces change. A shared repository lets reviewers check CLI and benchmark adapter changes together. The tool still tests released versions through the public interface. Score the selected files to measure delivery quality. Separate controls test the effects of additional computation and transfer.

## Acceptance criteria

At P0, also check the product boundary. Build, install and run Wombat without benchmark dependencies. Inspect the release contents. Confirm that datasets and run artifacts stay outside the working tree after the experiment.

Stage acceptance checks whether the evidence is complete. Zero gain and regressions are valid results. Before claiming reliable transfer for a scenario, check isolation, paired coverage and execution conditions in experiment B. All checks must pass. The lower bound of the 95% confidence interval for the primary metric must exceed zero. Otherwise report the measured difference and uncertainty.

| Stage | Scope | Conditions for acceptance |
|---|---|---|
| P0a Integration | Run the 3 synthetic tasks in the DSH decision. | Verify the model, isolation, actual instruction loading, traces and cleanup after cancellation. Exclude synthetic tasks from Office scores. |
| P0b Workflow | 3 Office development tasks covering furniture refinishing, inspection notices and the weekly monitoring report, K set to 1, one exploration per task in A. | Trace both trials and their file hashes for all three tasks. Check that grading uses the same files. Do not call the executor after selection. Formal acceptance requires official Docker, a trusted model gateway and official grading. Local checks cover only the development workflow. |
| P1 Decisions and budget | 10 Office development tasks, K set to 2, experiment A with Retry. | Complete at least one blind selection among multiple composition outputs. Check each selected trial, score and budget. Review all regressions and disagreements between internal and external judgments. Resume after interruption without repeating completed steps. |
| P2 Transfer | Assign a purpose to all 50 Office tasks and run experiment B. | Publish group counts and reasons for exclusions. Verify a nonempty holdout set with no leakage. Complete all scheduled pairs. Reproduce the primary metric, confidence interval, regression rate and cost from task results. Exclude development tasks from unseen tasks. |
| P3 Other scenarios | Select groups in advance from the 80 Code tasks and 70 Web tasks. Repeat experiment B. | Check inputs, loading, deliverable boundaries and official scoring for code repositories and front-end interfaces separately. Report coverage, effects and costs by scenario. Of the 60 Security tasks, list only approved offline defensive tasks separately. Exclude them from the main results. |
| P4 Successive improvements | At least 3 improvement batches and a separate reserved test set for experiment C. | Trace revisions and lesson sources for each version. Plot quality, regressions, asset size and cost by version. Confirm that scores never informed improvement. Without an independent holdout set, mark sustained gains as unverified. |

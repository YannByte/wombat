# Decision note: Measure Wombat Harness improvements with WorkBuddy-Bench

[中文](2026-12-12-workbuddy-benchmark.md) | English

Status: proposed

## Problem

[Workspace Cases and Suites](../product/2026-12-12-evaluation-cases.en.md) help users check a change in one project. To compare Wombat versions, we need a fixed set of external tasks. We want to know whether improvements transfer to new tasks and how much extra reasoning helps. If proposers see the final scoring rules or reasoning effort varies between trials, we cannot reliably attribute a score change to the Harness.

## Proposal

Use WorkBuddy-Bench for development evaluations. Start with Office tasks for documents and data processing. Then add Code and Web. See the [decision references](../../REFERENCES.md) for the Harness² experiments, tasks, scoring rules, and license. This proposal extends the evaluation methods in the [product decision](../product/2026-11-20-harness-improvement.en.md). Keep benchmark dependencies and data in the development environment.

### Select the execution model and reasoning effort

For the first Office run, use Codex with GPT-6.1 Terra at medium reasoning effort (`medium`). The command and configuration below illustrate the proposed development interface. Check the model ID and supported effort levels with the host and service in the target container.

```sh
corepack pnpm benchmark:workbuddy -- plan --suite office --host codex --model gpt-6.1-terra --effort medium
```

```yaml
executor:
  host: codex
  model: gpt-6.1-terra
  effort: medium
improver:
  host: codex
  model: gpt-6.1-terra
  effort: high
judge:
  profile: workbuddy
```

The command options `--host`, `--model`, and `--effort` override only the corresponding Executor settings. The Executor runs the baseline and candidate trials and produces the final deliverable. Specify a separate host, model, and reasoning effort for the Improver. It proposes changes, combines them, reviews trials internally, and reflects on the results. The external Judge uses the official scoring procedure for the dataset. If scoring requires a model, pin its identity and parameters separately. The example uses `high` to illustrate independent configuration.

Each plan must specify the execution model and reasoning effort. The adapter maps the model ID to a WorkBuddy model configuration and passes the effort level through the host. Before the run, check availability in the target environment and verify that the execution request carries both settings. Stop the affected group and explain the cause if a required value is missing or the model or effort level is unavailable. Never silently substitute a model or a default effort level. For each execution, record requested values, effective values confirmed by the host or service, and the source of that evidence. Mark missing confirmation as unconfirmed and conflicting evidence as a mismatch. Exclude both from the formal comparison for that configuration.

For a batch, generate one plan per combination of host, model, and reasoning effort. For example, test one model at `low`, `medium`, and `high`. Run a separate baseline for each combination. Keep the Improver and Judge settings fixed when comparing execution models.

### Freeze tasks and experiment conditions

Stratify the development and holdout sets by task category. Use 3 to 5 Office development tasks to check the workflow. For formal evaluation, start with 25 Office holdout tasks. Add 40 Code and 35 Web tasks for a total of 100. Save the dataset revision, checksums, split seed, and task IDs. Matching the paper’s sample sizes does not establish that the tasks are identical.

Freeze the Wombat commit, benchmark revision, container image digest, host version, role settings, initial Harness, task order, execution and improvement budgets, retry rules, and scoring settings. The proposed development interface uses `doctor` to check the environment, `plan` to preview and freeze settings, `run` to execute, `resume` to recover, and `report` to summarize results. Bind each run and resume to the same plan and fingerprint. Create a new plan if conditions change. On resume, reuse verified results and repeat only missing or invalid steps. If scoring fails, score the sealed deliverable again.

### Compare experiment groups

Use the same execution model and reasoning effort for the baseline and candidates on each task. Start each group with the same initial workspace and Harness. Fix permissions, time limits, and budget for each execution. First compare the original baseline with one RSI round. Then add the other groups.

| Group | Change from the reference | Question |
|---|---|---|
| Original baseline | Run the task directly | How well does the initial Harness perform? |
| Basic checks | Apply only preauthorized deterministic repairs. Record tasks with no applicable repair. | How much do checks alone help? |
| One RSI round | Start from the original baseline. Run one batch through the [improvement loop](../architecture/2026-12-13-harness-improvement-loop.en.md) and select a version after proposal, execution, and evaluation. | How much does one round help? |
| Multiple RSI rounds | Increase the round count and record the extra budget. If composition produces a new revision, execute and evaluate it independently in the next round. | Is further exploration worth the cost? |
| Lesson reuse | Enable lessons from earlier tasks with the same RSI round count and budget | Do lessons help on new tasks? |
| Retries with the same budget | Run the original Harness repeatedly within the total RSI budget. Select the result by a predefined rule. | How much does extra computation alone help? |

Follow the [RSI proposal and reflection process](../architecture/2026-12-12-harness-rsi-orchestration-and-reflection.en.md). Use only public task requirements, permitted inputs, and visible execution evidence. If no user correction is available, record the evidence gap for the domain-specific proposal. Specify in advance that the baseline stands if no candidate qualifies. Keep that task in the study. In separate experiments, disable one feature at a time to measure the effects of invariant proposals, domain-specific proposals, composition, blind review, and lesson reuse.

Start each independent repetition with an empty lesson library. Isolate libraries by group, execution configuration, domain, and repetition. The lesson group can read only lessons confirmed under product rules on earlier tasks in the same sequence. Other groups cannot read or store lessons across tasks. Use the same task order for all groups within each repetition.

### Isolate execution from scoring

Provide a development runner under `benchmarks/workbuddy/`. An adapter installs the Harness revision that Wombat selects in the host’s native layout in a fresh WorkBuddy task container. Check loading evidence. Report file changes, observed loading, and task improvements separately. Retain workspace rules for access to materials and writes. Change only disposable copies.

The Executor and Improver can read only task instructions and authorized materials. Isolate hidden tests, reference answers, rubrics, and scoring outputs. Restrict network access to prevent retrieval of answers from public sources. Lock the final revision and deliverable digest before independent scoring by the official verifier. Never use official results to select a candidate, retry a solution, create lessons, or adjust the current holdout set.

Obtain the upstream data and runner separately in an environment permitted by the license. Keep datasets, credentials, raw traces, and deliverables outside the repository. Limit repository contents for this benchmark to adapter code, experiment configurations, split manifests, and reviewed, redacted summaries.

### Measure gains and costs

The primary measure is the change in task quality after Wombat. For each task and repeat, subtract the original workspace score from the external score of the selected delivery. Average the differences across valid pairs. Report new revisions and reused deliveries separately. If every task falls back, a zero difference means only that the deliveries stayed the same. The current conversation can review development tasks and propose changes. Report those results separately and exclude them from independent holdout runs.

Pair results by task and repetition. For each domain, report the mean official score, all-pass rate, score difference, and counts of improved, tied, and regressed tasks. Give the three domains equal weight in the overall score. Run three independent repetitions with different task order seeds. Report the mean and standard deviation. Seeds reproduce the task order. Model sampling can still vary.

Report planned tasks, valid pairs, timeouts, execution failures, missing scores, unconfirmed settings, and mismatches. Retain official zeros. Never assign zero to a missing score or report only successful tasks. Report tokens and elapsed time separately for execution, improvement and internal review, and external scoring. Calculate the difference in total tokens only when both sides report totals. Identify unobserved counts. Include all trials, retries, and selection costs in the budget comparison. Show external scoring costs separately.

## Alternatives considered

Workspace regression suites represent user tasks, but inputs and scoring conditions differ across projects. Bundling the upstream runner would impose container, licensing, and data management requirements on users. A separate development adapter lets us reuse official scoring. We must maintain host compatibility, isolation, and the records needed to reproduce each experiment.

## Acceptance criteria

1. The plan preview lists tasks, model settings for each role, budgets, and estimated calls. Test the scope of command overrides, invalid effort levels, unavailable models, and silent fallback. Require evidence from a real container before labeling results as GPT-6.1 Terra at medium reasoning effort.
2. Use Office development tasks to test the baseline, one RSI round, revision loading, sealing of deliverables, official scoring, and offline comparison report. Verify that scoring materials remain inaccessible during proposal, execution, selection, and reflection.
3. Simulate interruption, missing scores, configuration drift, and attempts to read another group’s lessons. Verify that recovery avoids duplicate calls, missing scores remain distinct from zero, and lessons stay isolated.
4. Complete the Office holdout evaluation and repeated trials across all three domains using the frozen manifest. Trace each pair to its conditions, scores, regressions, and costs. Distinguish the effects of retries with the same budget from lesson reuse. Acceptance of the process does not require a positive score change.

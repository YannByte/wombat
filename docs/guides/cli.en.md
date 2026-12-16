# Wombat CLI guide

[中文](cli.md) | English

Suppose the agent calculates the correct totals each month but often omits the sources. How can you tell if new instructions help? Test both versions with the same ledger. Does the revised report cite its sources? Are the totals still correct?

| Your task | Where to start | Does it need a model? |
|---|---|---|
| Check instructions, Skills, Hooks, and workflow references | `wombat check` | No |
| Describe a problem in your current Agent | Invoke the Wombat Skill | Yes |
| Review an existing result | `wombat view --project . --evaluation EVALUATION_ID` | No |
| Save a task to repeat later | Save it with `case_save` and preview the run with `suite_plan` | Only the trial needs a model |

Open a terminal in your project directory. Run `wombat --version` and `wombat --help` first. If the help omits `check` or `view`, check which version your terminal uses. Run `wombat system doctor --project . --json` to check the installation. Run `wombat system update --check` to check for updates. See the [installation guide](installation.en.md) for installation and recovery.

## Start in the current Agent

Ask the Wombat Skill to check the monthly report process. Identify the report, the source references it must include, and the totals that must stay correct. Review which materials, model services, and budget a trial would use. Exclude credentials and unrelated files. See [privacy and local data](../reference/privacy.en.md).

Use `wombat check` in the project directory for a local inspection. Add `--agent codex` to narrow the scope or `--json` to read the summary and structured result in `data`. This check runs without a model. Use `wombat view CHECK_ID:FINDING_ID` to inspect the evidence. Run `wombat improve --from CHECK_ID:FINDING_ID` to request a candidate. Rules rechecks it in isolation and leaves the workspace unchanged.

## Start from a saved task

Try `wombat eval "Monthly report" --executor-agent codex --executor-model MODEL` with your execution model. Use `--case CASE_ID` to select a specific task or `--suite SUITE_ID` for a regression suite. If several tasks match, select one from the list. To improve a report, preview the goal, checks to preserve, target file and budget first.

```sh
wombat improve "Cite sources in the monthly report" --case CASE_ID --executor-agent codex --executor-model MODEL --strategy sequential --steps 1
wombat status ID
wombat resume ID
```

Both planning commands stop at the preview. Choose separate proposal and review models with `--improver-model` and `--reviewer-model`. Use the plan ID to check progress or continue. When asked to approve, run `wombat system approve ID` in a terminal with the approval request ID. Review the scope, type `yes` to approve and retry the original command. Stop if you decline. Add `--json` for details and the next step.

**Choose an Agent and model for each role**

Use `wombat agents` to check availability and capabilities. Use `wombat models --agent codex` to find model IDs, reasoning efforts and Fast support. An unknown value means the Agent did not confirm the option. These queries run no tasks. Replace the example IDs below with available models.

```sh
wombat improve "Cite sources in the monthly report" --case CASE_ID --executor-agent codex \
  --executor-model EXECUTOR --executor-effort medium --executor-fast \
  --improver-agent codex --improver-model IMPROVER --improver-effort high --improver-fast \
  --reviewer-agent codex --reviewer-model REVIEWER --reviewer-effort medium
```

The executing Agent determines the Harness layout. The example runs execution and improvement in Fast mode and reviews separately. An unspecified role inherits the execution settings. A different Agent requires its own model. Changing the Agent or model resets unspecified effort and speed. Use `--reviewer-speed fast` for Fast review. If an option cannot be confirmed, check the affected role and create a new plan. With `--improver-agent current`, omit all other improver options. Standalone `wombat eval` needs no improver.

Scripts can call `agent_list` and `model_list` through `wombat system call`. In `improvement_plan` use `agent`, `model`, `effort` and `speed` for execution. Set `improverAgent`, `improverModel`, `improverEffort` and `improverSpeed` for improvement. In `baseline` mode put these four fields inside `exploration`. Use `reviewerAgent`, `reviewerModel`, `reviewerEffort` and `reviewerSpeed` for review. Resume uses the frozen settings.

Add `--suite SUITE_ID` to `wombat improve` to check other tasks. For example, the primary task asks for sources in a monthly report while the suite checks totals and formatting. Use `--repetitions 3` to repeat each case three times. Supported counts are 1, 3 and 5. The plan freezes task cases for the same target file, their inputs, purposes and counts. A primary case listed in the suite counts once. After selection, Wombat runs fresh pairs for the selected revision, including the primary case. Missing required evidence, insufficient budget or a regression in protected behavior blocks recommendation and application. The delivery selection stays sealed.

Scripts can pass `suiteId` or specify additional cases through `caseSettings` in `improvement_plan`. The primary case uses `improve`. Other cases default to `preserve`. Set `purpose`, `repetitions` and the change threshold `threshold` per case. Results marked `observe` are for review only. Read the selected revision’s `summary` for outcomes by case and `samples` for each pair’s evidence.

In another terminal, check the run with `wombat status ID` before choosing a command.

| Command | What happens to work in progress | Can I resume? |
|---|---|---|
| `wombat pause ID` | Finish the current call and pause before dispatching another. | Yes |
| `wombat cancel ID` | Request immediate cancellation of in-flight calls and keep completed results. | Yes |
| `wombat stop ID` | End a running or paused task and keep existing results. | No |

Check status again to confirm the change. To continue a paused run, use `wombat resume ID`. Elapsed time and spent sessions still count against the budget.

For Agents with a per-request time limit, use `wombat resume ID --step-budget-ms 60000 --json` for a 60-second window. Continue with `wombat resume ID --continue TOKEN --step-budget-ms 60000 --json` only when `status` is `in_progress`, `next.operation` is `resume` and `next.continueToken` is present. Poll while work is running. If one call and cleanup cannot fit, increase the window and resume manually. The terminal follows these continuations automatically without `--json`.

Scripts can pass `stepBudgetMs` when starting or resuming an evaluation, suite or exploration. Check `run.runState` for an evaluation or `runState` for a suite or exploration to see status, version, elapsed time and spent and reserved sessions. Only when the run paused with `yielded` and has a `continueToken`, send the token with the original run reference to the corresponding resume operation. Replaying an old token only returns progress.

After reviewing the diff, request a write with `wombat apply CHANGE_ID --revision REVISION`. For an exploration candidate, add `--evaluation ID --run RUN_ID --assessment ID` to cite its exact assessment. Request a reversal with `wombat undo RECEIPT_ID`. Approve each write separately.

## Check a workspace locally

In the following sections, names such as `check` and `change_review` are values of `params.action`. Run `wombat system api harness --output-schema --json` for the complete request and result formats. Send one JSON object at a time to `wombat system call --json` on standard input.

**Review pending operations in a terminal.** When `status` is `waiting` and `next.operation` is `system.approve`, run `wombat system approve ID`. Replace ID with `next.continueToken`. Check the workspace, materials, models, budget or write scope. Type `yes` to approve and retry the original request. Stop on refusal. Scripts cannot grant approval.

Replace `/path/to/project` with the absolute project path. This command works in common shells on macOS and Linux.

```sh
printf '%s\n' '{"method":"harness","params":{"action":"check","project":"/path/to/project"}}' | wombat system call --json
```

The check reads project files without running workflow commands. Wombat selects DSH if the project contains a `.dsh` directory or declares DSH in `package.json`. Otherwise, it selects Codex. To check all three Agents, add `"configurationAgents": ["codex", "claude-code", "dsh"]` to `params`.

### Decide what to do with the findings

In the full report, `harnesses` lists assets, references, dependencies, and gaps in static discovery for each Agent. An `expected` asset should be available under the current rules. Actual loading requires runtime evidence.

| Question | Where to look |
|---|---|
| How many issues did the check find? | `summary.totals` covers the entire check. Compare the match count in `summary.matched` with the number of findings in the response, `summary.returned`. |
| Did the scan miss files? | `truncated` indicates a scan limit. See `summary.coverage` for counts. Open `summary.reportPath` for all findings, files read, and documents inspected. |
| What evidence supports a finding? | Call `check_findings` with `project` and `checkId`. Filter by relative `path`, `rule`, or `status`. The default includes confirmed issues and unconfirmed findings. Use `findingId` for one finding. |
| How do I request a fix? | For a `repairable` finding, send the project, check ID and finding ID to `improvement_start`. Use `improvement_status` with the same `project` and the returned `explorationId` to read a rule repair or task exploration. |
| Did the change fix the issue? | Call `recheck` with `project` and the original `checkId`. Add `findingId` to check one item. For a full check, `changes` distinguishes new, resolved, removed, open, and unmatched findings. |

### What the check can establish

- **Skill directories.** Wombat checks `skills/` at the project root by default. Add relative paths such as `plugin/skills` to `sourceSkillRoots`. Each source directory supports one level of `<name>/SKILL.md` files. See `coverage` for the directories and exclusions.
- **DSH configuration.** Wombat also checks `.dsh/skills/` and `.agents/skills/`, including Markdown Skills directly in those directories. For duplicate names, the DSH directory takes precedence. The check covers paths in `dsh.bundle.patch` in `package.json`, the YAML list structure, the `scripts.check` entry, and Markdown files in a declared `prompts/` directory. Wombat reads embedded expressions as data. You need Agent events to verify how the Agent combined and loaded the configuration.
- **Workflow references.** Wombat resolves relative paths from the Markdown file that contains each link. It follows references to materials that a workflow explicitly uses. For Make, it looks for one literal target in the selected working directory. A dynamic target or an uncertain directory can give an `unconfirmed` result.

See the [plugin guide](plugin.en.md) for the plugin workflow. See the [CLI reference](../../apps/cli/README.md) for input and output limits and exit codes.

## Prepare a candidate revision

If Rules returned a candidate, inspect its diff with `change_review`. To edit `AGENTS.md`, `CLAUDE.md`, or a `SKILL.md` in an Agent Skill directory, call `propose` with the absolute `project` path, relative file `path`, `goal`, and complete new `content`. For an existing file, set `expectedSha256` to the SHA-256 digest of the original. For a new file, set `expectedSha256: null`.

To update instructions and Skills together, include up to seven `additionalFiles` with the initial proposal. Supply `path`, `expectedSha256`, and `content` for each. Review `files` and the complete diff before applying. Trial results cover the entire revision. After interruption, check each file’s `written` flag before resuming the same revision or using its receipt to undo partial writes.

To check a candidate before writing, call `check` with `project` and a `candidate` containing `changeId` and `revision`. Call `change_review` with `changeId` to see the active revision. Add `revision` to inspect an earlier diff. To revise the candidate, call `propose` with `changeId`, the current `activationVersion`, and complete new `content`. Review the diff again. Saving a candidate leaves the project files unchanged.

### Verify Skill discovery and activation

Call `skill_evaluate` with the candidate's `changeId`, `revision`, and `agent`. Use the Agent's native layout, such as `.agents/skills/<name>/SKILL.md` for Codex. In `files`, list the project-relative paths of relevant instructions, other visible Skills, and dependencies. Both sides use the same materials. For a new Skill, the baseline omits the Skill. For an update, the baseline uses the original text.

Omit `cases` to check discovery alone. To test activation in isolated Codex sessions, specify a fixed `model` and up to 24 requests.

| `kind` | Example request for a monthly report Skill | What to check |
|---|---|---|
| `positive` | Prepare a monthly report from this ledger. | Does the Skill activate when needed? |
| `negative` | Only standardize the headings in this monthly report. | Does a similar request trigger the Skill by mistake? |
| `explicit` | Use the monthly Skill to prepare the report. | Does the Agent load the named Skill? |

For a description change alone, set `descriptionOnly: true` and leave everything else unchanged. Set `split` to `development` or `holdout`. Reuse the same development requests as you refine the description. Test the selected revision with separate holdout requests.

Results distinguish static discovery, native discovery, and activation for each request. Claude Code and DSH currently support static discovery only. Codex needs a model and native events. Insufficient evidence gives `unconfirmed`. See `reportPath` for the revision's evaluation record. To verify the monthly report, check the actual output.

## Compare two runs with the same ledger

### Define the criteria first

Suppose you checked `ledger.csv` and verified that the monthly total is 12500. You want to improve source citations and preserve the correct total. In `criteria`, use `purpose: "improve"` for citations and `purpose: "preserve"` for the correct total. Keep the reference answer in the criteria and out of the `prompt`.

Criteria are mandatory by default. To track readability for information only, set `mandatory: false` on that criterion. Its result appears in the comparison. It cannot establish an improvement or block selection. Each plan needs at least one mandatory criterion. Automatic improvement requires both a mandatory improvement goal and a mandatory preservation check.

This request creates a baseline plan for the original instructions. Save the JSON as `plan.json`. Replace the project path, `MODEL_ID`, file names, and expected total. On macOS or Linux, run `wombat system call --json < plan.json`.

```json
{
  "method": "harness",
  "params": {
    "action": "evaluation_plan",
    "mode": "baseline",
    "project": "/path/to/project",
    "target": "AGENTS.md",
    "agent": "codex",
    "model": "MODEL_ID",
    "prompt": "Prepare a monthly report from ledger.csv and save it as report.md.",
    "files": ["ledger.csv"],
    "criteria": [
      {"id": "sources", "purpose": "improve", "kind": "content", "path": "report.md", "rubric": "Each total cites its source in the ledger."},
      {"id": "total", "purpose": "preserve", "kind": "content", "path": "report.md", "rubric": "The monthly total is 12500."}
    ]
  }
}
```

If you have a candidate, remove `mode`, `project`, and `target` from the example. Supply `changeId` and `revision` instead. By default, Wombat runs the baseline and the candidate separately. Add `mode: "candidate"` to run only the candidate.

To reuse a baseline, copy `evaluationId`, `runId`, `trialId`, and `assessmentId` from `run.baseline` into `baseline`. The task, inputs, scope, Agent, model, criteria, and time limit per trial must match. Wombat must still be able to verify the original evidence.

### Select the evidence and scope

| Criterion `kind` | Question | Settings |
|---|---|---|
| `artifact` | Did the trial create or change the file? | Specify a relative `path`. Use `expectedSha256` to check the contents. |
| `content` | Does the output meet the requirement? | Supply a `path` and a `rubric`. An independent grader receives the task, the selected text from one trial, and the criteria. |
| `command` | Did the command succeed? | Supply the complete `command` on one line. Codex uses the exact command at the isolated workspace root and its exit event. |

For a blind comparison of text quality, select the file in `blind.path` and the criteria in `blind.dimensions`. Both content review and blind comparison require new or changed UTF-8 text. Blind comparison accepts up to 16 KiB per file. For content review, Codex can read the full archived files from a read-only directory for this trial. Wombat can skip a blind comparison if the text contains identifying information. A preference cannot override a failed requirement.

- **Codex** supports commands and file outputs. Select `AGENTS.md` or `.agents/skills/<name>/SKILL.md` as the baseline target. The default `effectiveScope` is `workspace`. To test personal settings too, submit a plan through `wombat system call --json` with `effectiveScope` set to `workspace+user`. List paths relative to your home directory in `userFiles`. You can select `.codex/AGENTS.md`, `.codex/AGENTS.override.md`, or `.codex/skills/<name>/SKILL.md`.
- **Claude Code and DSH** support static inspection, static Skill discovery and reading selected native records. They cannot open execution or review sessions. Choose an Agent with the required session access explicitly. Wombat never switches automatically.

Use `files` to select the materials the task needs. Use `source.path` and an optional `source.line` to identify a correction. Keep the correction file separate from the execution materials. For a `domain-specific` proposal, the selected line or file must contain nonblank text of at most 4096 bytes. Planning checks this limit before starting a baseline. An `invariant` proposal does not use the correction text.

### Start, resume, or repeat a run

Choose the executor with `model`. Optionally set `reviewerModel` for reviews and exploration proposals. It defaults to the execution model. Limit model sessions with `maxSessions` and task attempts with `maxAttempts`.

Check `plan.status` first. If it is `blocked`, examine `capabilityGap`. If it is `ready`, check the number of executions in `specs`, the materials, and the budget. Get approval before you start.

| Task | Action | Identifiers |
|---|---|---|
| Start the first run | `evaluation_run` | `evaluationId` and a new `requestId` |
| Check progress and evidence | `evaluation_status` | `evaluationId` and an optional `runId` for a specific run |
| Finish work after an interruption, cancellation, or recoverable failure | `evaluation_resume` | `evaluationId`, the original `runId`, and a new `requestId` |
| Start a new run after the previous one ends | `evaluation_rerun` | `evaluationId` and a new `requestId` |
| Look up an assessment | `evaluation_assessment` | Supply the complete `run.baseline` or `run.candidate` in `reference` |
| Rescore archived evidence | `evaluation_rescore` | The same `reference` and a new `requestId` |

When anonymity is unavailable, run `wombat system review EVALUATION_ID` in the project terminal. Add `--run RUN_ID` for multiple runs. By default, review the candidate or the baseline if it is the only side. Use `--side baseline` or `--assessment ID` to choose another version. Check the trial reference and files, then enter the reviewer and a comment. For each content rubric, enter `pass` or `fail`, quote the file and explain why. Press Enter to keep a judgement. Type `yes` to save a separate assessment. The record identifies the source and prior assessment. The blind comparison remains unavailable. Human review cannot supply missing Agent events.

Rescoring uses the frozen criteria. Content review requires fresh approval for a model call. The resulting `reference` identifies a new assessment. The original assessment and comparison remain unchanged. Resume a child evaluation through its parent suite or exploration.

For a static repair, `improvement_start` accepts a total `timeoutMs` (default 60000). Start and resume accept `stepBudgetMs`. A pause preserves the original time limit and completed operations. A stopped or interrupted task has no recommendation unless final verification and successful completion were recorded together. The status query checks the evidence again.

For scripted run control, read the active parent’s `segmentId`. Use `evaluation_cancel` with `evaluationId` and `runId`, `suite_cancel` with `project` and `suiteRunId`, or `exploration_cancel` with `baseline`. For pause or stop, replace `_cancel` with `_pause` or `_stop`. Include the observed `segmentId` in each request. An old ID cannot affect a later segment. Send `project`, `explorationId` and the paused `segmentId` to `improvement_resume`. Replaying the original request only returns existing progress.

**Recover a committed result.** Before calling `propose`, `evaluation_plan`, or `lesson_propose`, a script can generate and save an `operationId` such as `monthly.2026-12.1`. Use 1 to 128 ASCII letters, digits, periods, underscores, colons, or hyphens. If the response is lost, repeat the same operation with the same ID and inputs in the same workspace to recover the original reference. Use a new ID for different inputs to avoid `CHANGE_CONFLICT`. An ID conveys no approval.

If you resend a run request, keep the original `requestId`. Wombat returns the existing run. A resumed run repeats only unfinished trials and trials with invalid evidence. After a cancelled review or blind comparison, Wombat can retry with the saved files. Cancelled sessions count toward the session budget. They do not consume the retry for invalid output. Create a new plan if materials, the candidate, Agent conditions or relevant plugin bindings change.

## Review the offline report and decide whether to adopt the change

Run `wombat view --project . --evaluation EVALUATION_ID --open` to create and open a local HTML file. Omit `--open` to create the report and print its path. To view another record, change the selection options.

| Record | Options |
|---|---|
| One task run | `--evaluation EVALUATION_ID --run RUN_ID` |
| Exploration history | `--evaluation EVALUATION_ID --run RUN_ID --trial TRIAL_ID --assessment ASSESSMENT_ID` with all four IDs from the original baseline |
| Candidate diff | `--change CHANGE_ID` with an optional `--revision REVISION` |
| Skill activation evaluation | `--skill EVALUATION_ID` |
| Batch regression | `--suite SUITE_RUN_ID` |

Filter for regressions and failures first, then check unconfirmed items. Press J and K to move through the filtered results. Compare the baseline and candidate outputs side by side. Click a review quote to find it in the output. Suppose the original report omitted the sources. If the candidate adds them and keeps the total at 12500, the results are `improved` and `preserved`. If the baseline total was wrong and the candidate corrects it, the preservation result is `restored`. That result alone cannot establish a target improvement. Missing evidence on either side gives `unconfirmed`. If both reports already cite the sources, the improvement criterion gives `baseline_passed`. An output identical to the input copy cannot establish that this trial generated it.

The report shows task and review tokens separately. Review costs zero tokens when no review model ran. If the Agent reports only individual counters, the page shows those counters. The value `unavailable` indicates missing data.

The report cannot modify your project. Review the diff and evidence in the Agent before approving a write. Check for sensitive information before sharing the report.

### Use a receipt to verify or undo a change

Apply and undo require separate decisions. An approved exploration still needs a review before writing changes.

1. Check the diff again with `change_review`. To reselect an earlier revision, verify that it has check evidence or valid trial evidence. After approval, call `change_reselect` with the same `changeId`, target `revision`, current `activationVersion`, `reason`, and `requestId`. Repeating the request returns the original selection result.
2. Get separate approval to write the file. Call `change_apply` with the reviewed `changeId`, `revision`, and latest `activationVersion`. To cite a trial, put the candidate's `evaluationId`, `runId`, `trialId`, and `assessmentId` in `verification`. For an exploration candidate, use `recommendation.verification` when you reselect or apply the recommended revision.
3. Save the returned `receiptId`. Use it with `change_recheck` to check the file or with `change_undo` to undo the change. Wombat checks the target and dependencies before a write. It checks the applied content before undo. If there is a conflict, inspect later edits before you proceed.

## Save a task to repeat later

Save a repeatable task as a Case. Group related Cases into a Suite. For example, before you upgrade a model, use last month's ledger to check whether the new model cites the sources and calculates the correct total.

### Select materials from a real task

Call `task_resolve` with `project`, the task `prompt`, and selected `materials`. For each file supply a relative `path`, the original `sha256`, a `role` of `input`, `trace`, `delivery`, or `correction`, and a `retain` flag. Confirm which copies to keep before submitting. Manually supplied files cannot prove what the Agent loaded.

To import one turn from a native session, call `task_resolve` with `project`, `agent`, `sourceRef`, and `materials: []`. Choose a file in the Agent's record directory. The defaults are `~/.codex/sessions/` for Codex, `~/.claude/projects/` for Claude Code, and `~/.dsh/sessions/` for DSH. For multiple turns, specify the turn number starting at 1, as in `session.jsonl#2`. DSH also accepts `.jsonl.zstd`.

After approval, the Agent plugin opens the selected file in read-only mode, verifies the workspace, and extracts the prompt and trace for that turn. Wombat keeps `native-trace.json` locally. It can contain commands and tool output. The trace cannot prove everything the Agent loaded. To include inputs or deliverables, submit the materials manually.

Use `task_read` with `project` and `taskId` to see gaps. Add `artifactId` for the complete Base64 content of one file. Select a changed external reference again. To save a Case, call `case_save` with `fromTaskId`, `project`, `title`, and `criteria`. The Case inherits the prompt and inputs. The executor receives no original deliverables, traces, or corrections.

### Save and maintain Cases

- **Save an existing result.** Call `case_save` with `project`, `title`, and the completed task's `fromEvaluationId`. For a Skill activation evaluation, use `fromSkillEvaluationId` instead. Resubmit the original requests and splits in `probes` so that Wombat can verify their digests.
- **Ask a model for a draft.** Confirm the model and the materials you can send. In `case_draft`, use `from_correction` for a correction or failure evidence. Use `from_skill` for the target Skill and selected adjacent Skills. After review, call `case_save` separately to save the draft.
- **Check for input changes.** Browse Cases with `case_list` and inspect one with `case_get`. The default `workspace_ref` tracks workspace files. If a Case becomes `stale`, inspect the files in `stalePaths`. Use `case_refresh` only when you accept the new contents. If the ledger has changed and you want the original, pass both `fromEvaluationId` and `inputMode: "frozen_fixture"` to `case_save`. Wombat verifies the archived inputs from the first completed run with its own trial and records the source in `provenance.trial`. Missing or damaged evidence prevents saving.
- **Maintain and export Cases.** Supply `project`, `caseId`, and the current `revision` for `case_update`, `case_archive`, or `case_export`. For export, prepare a separate copy in `redacted`. Set `destination` to the absolute path of a new JSON file. Review the copy and destination in the terminal before approving.

In the workspace directory returned by `case_list`, each Case has a YAML file in `cases/`. You can edit or rename it. Keep its `id` and resolve duplicate IDs before using the Cases.

### Select a regression mode

Call `suite_plan` with `project`, `agent`, and `mode`. Select Cases by `target`, `tags`, or `caseIds`. To reuse a fixed set, save a YAML file in `suites/` with an `id` and an ordered `caseIds` list. Pass `suiteId` and omit `caseIds` and `tags`. Planning freezes Cases and selected inputs. Later edits affect only new plans.

Set `repetitions` to 1, 3 or 5. In `caseSettings`, override the `purpose` (`improve`, `preserve` or `observe`), repetitions and `threshold` per `caseId`. For paired runs, read `summary.cases` before `summary.totals`. Totals group results by purpose and metric and give each complete Case equal weight. Incomplete pairs show gaps and stay out of the mean.

| Goal | `mode` | Additional inputs |
|---|---|---|
| Repeat selected tasks | `regression` | A fixed `model` |
| Compare two models with the same Harness | `model_upgrade` | `baselineModel` and `candidateModel` |
| Check whether a shorter Harness loses required behavior | `harness_pruning` | A fixed `model` and the candidate's `changeId` and `revision` |

Check the estimated session count, time limit, and reasons for skipped Cases. Wombat skips stale Cases with `CASE_STALE`. A skipped Case gives no evidence of a regression. After approval, call `suite_run` with `project`, `suiteRunId`, and `requestId`. Check progress with `suite_status`. If the status is `interrupted`, use `suite_resume` with a new `requestId` to resume the same Suite.

## Explore alternatives when you have no candidate

To include static findings, pass `findings` with up to eight `checkId` and `findingId` pairs. For a direct task, put the list in `exploration`. Harness² can recheck those findings on candidate revisions. Read `attempts[].rechecks` for the evidence. An unresolved finding does not block a trial. Use `staticCheck` for required prerequisites. The session estimate includes scheduled trials and reviews, excludes retries and can exceed the approved budget. The budget still limits actual use.

For a saved Case, give `improvement_plan` the Case ID, revision and goal. To supply a task directly, set `mode` to `baseline` in `improvement_plan`. In `exploration`, specify the `goal`, behavior to `preserve`, and the limits `steps`, `maxSessions`, and `timeoutMs`. Include at least one improvement criterion and one preservation criterion. The session budget includes baseline and candidate executions and model calls for all roles. Use `exploration.improverModel` for proposals, `reviewerModel` for review and `model` for execution.

Check `improvement.budget` and, for multiple Cases, `improvement.validation` before running. The fingerprint in `plan.contextSha256` links the frozen improvement plan. For a standalone evaluation use `evaluation_plan`, which excludes `exploration`.

| Direction | When to use it | Evidence |
|---|---|---|
| `invariant` | You need a general rule, such as checking sources before delivery. | Task requirements, baseline evidence or inspection findings |
| `domain-specific` | You need a business rule, such as citing a specific ledger column. | Task materials, traces or an authorized correction identified by `source.path` and `source.line` |

**Propose in the current session.** Add `--improver-agent current` to `wombat improve`, or set `improverSource` to `current` and omit the proposal model settings. The current session also composes proposals from both directions. To handle only composition, set `currentRoles` to `["composer"]`.

When the status is `awaiting_proposal`, ask the current session to read the local file at `handoff.inputPath` and inspect the listed evidence as needed. Use `exploration_submit` with `baseline`, `handoffId`, `role` and a `result` matching the file’s contract. Identical submissions are safe to retry. The current session consumes no extra model session and cannot submit executions, grades or blind comparisons.

After the baseline completes, pass `run.baseline` and a unique `requestId` to `improvement_start`. Both methods return `ImprovementResult`. Send `project` and `explorationId` to `improvement_status` for the method revision, usage, candidates and evidence gaps. Send the baseline to `exploration_status` for batch details. Each entry in `batches` lists approaches and evidence in `attempts` and role calls in `calls`. Look up the attempt submitted for verification by `final.attemptId`. You can retry the same request. Create a new plan to change conditions.

Harness² defaults to both directions and one sequential step. For JSON requests, set `options.directions` to a list of directions and `options.strategy` to the strategy in the improvement settings. Omit the strategy and `steps` for a single-direction control. Use `--strategy sequential --steps 3` to build on successive compositions. Use `--strategy parallel --steps 3` for three independent composers with the same six probe results. Both strategies budget for three baseline runs, six directional probes and three composition runs. Include calls for proposals, composition, selection and final verification in your budget.

For current-session composition, supply `action`, `parents`, `reason` and `proposal`. For `merge`, list at least two parent attempts and provide a new proposal. For `adopt`, list one parent. For `keep`, leave the parent list empty. Use `proposal: null` for the last two actions. All three decisions require a fresh task run.

Read `selection.selected` for the chosen delivery. Selection compares only valid composition outputs. Use `exploration.deliveryChecks` for public requirements. Read `verification.status` and `verification.reason` for the verdict. A successful static recheck establishes only that the original finding was resolved. Only a revision in `recommendation` passed the required verification. Review the diff and get separate approval before writing.

If the process exits unexpectedly, run `wombat status ID`. For `paused` with `EXPLORATION_WORKER_LOST`, run `wombat resume ID` to continue the same round. Scripts can get the paused `segmentId` from `improvement_status` and pass it with the project and exploration ID to `improvement_resume`. A status query starts no work. On resume, Wombat checks child runs, keeps completed branches, and finishes pending steps. Elapsed time and spent sessions still count. The exploration stops when its time budget runs out.

## Reuse verified lessons in a new task

### Review the evidence before you confirm a practice

After Wombat seals the delivery selection, call `reflection` with `baseline` and `attemptIds`. List the primary attempt first. Include only the other attempts you authorize for review. You can select a rejected attempt or a trial that kept the original. Cite `selection` for the choice or `attemptId/criterionId` for a trial observation. The choice alone cannot establish a task quality gain.

For a formal assessment, call `reflection` with the candidate's `verification`. Use `alternatives` for other candidates compared with the same baseline. Use `feedback` to explain your choice. To review a user correction alone, supply `project`, `source`, `agent`, and `model`. Use `reflection_review` with `reflectionId` to inspect the observation, possible cause, proposed test, and limitations. Keep only the analysis if the evidence cannot isolate the effect of a change. The current session can supply `cue`, `practice`, `observation`, `evidence`, `hypothesis`, `nextTest` and `limitation` in `suggestion` on `reflection`. Cite a verified criterion ID or `correction` and get separate approval to save. If no lesson transfers, explain why in `noEntry`. For a joint result with no isolated effect, also supply `edits` in component order with the line, evidence, change and limitation for each edit.

1. Call `lesson_propose` with `project`, `agent`, `target`, and the task category `taskKey`. Specify the `topic`, `practice`, `counterexample`, and conditions in `invalidWhen`. Use `dependencies` to lock file versions and `criterion` to suggest an additional check.
2. Supply `source` for a user convention. For a trial observation, include `verification` and the improved `criterionId`. Either can include a `reflectionId` for the same evidence.
3. Call `lesson_review` with `project` and a `lesson` that contains `lessonId` and `revision`. Get separate approval for that revision before you call `lesson_confirm`. To change a practice, refer to the old revision in `previous` and repeat proposal and confirmation. To suspend a revision, supply a `reason` to `lesson_suspend`.

### Test the lesson on a new task

You can also edit Markdown files in `lessons/`. After changing the body or front matter, call `lesson_review` with only `project` and `lesson.lessonId` to review the new revision and confirm it separately. The file cannot grant approval.

Use `lesson_query` to find confirmed lessons for a workspace, Agent, target, and task category. Filter by `basis` to select a user `convention`, trial `observation`, or `holdout` result. Ask the user to resolve conflicts. Current instructions take priority.

When you start with `improvement_plan`, the primary case ID is the default task key. To reuse lessons across cases, supply the same `taskKey`. Only confirmed lessons with valid evidence for the same workspace, target and Agent qualify. Automatic selection skips topics with more than one applicable revision. Use `lessons` to select specific revisions.

In `evaluation_plan`, use the same `taskKey` and specify up to four exact revisions in `lessons`. Select one per topic. The plan locks those revisions. The `lessonUses` field records only additional criteria and new practices or components the candidate uses. Applying another revision to the same file does not automatically invalidate a lesson. Undoing a supporting revision does. Create a new plan if a precondition changes.

For example, put next month's ledger at the same path. Generate and test candidates first without lessons and then with only the selected lesson. Use the same new ledger, task, Agent, and criteria for both. Call `lesson_holdout` with `project`, `lesson`, and the two candidate trial references as `control` and `treatment`, respectively. Wombat proposes a holdout revision only if the added component explains the difference, the target improves, and all requirements pass. Confirm that revision separately.

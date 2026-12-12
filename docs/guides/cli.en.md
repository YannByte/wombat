# Wombat CLI guide

[中文](cli.md) | English

Suppose the agent calculates the correct totals each month but often omits the sources. How can you tell if new instructions help? Test both versions with the same ledger. Does the revised report cite its sources? Are the totals still correct?

| Your task | Where to start | Does it need a model? |
|---|---|---|
| Check instructions, Skills, Hooks, and workflow references | Send `check` to `wombat system call --json` | No |
| Describe the problem and review proposed actions | `wombat agent --project .` | Yes |
| Review an existing result | `wombat view --project . --evaluation EVALUATION_ID` | No |
| Save a task to repeat later | Save it with `case_save` and preview the run with `suite_plan` | Only the trial needs a model |

Open a terminal in your project directory. Run `wombat --version` and `wombat --help` first. If the help omits `agent` or `view`, check which version your terminal uses. Run `wombat system doctor --project . --json` to check the installation. Run `wombat system update --check` to check for updates. See the [installation guide](installation.en.md) for installation and recovery.

## Ask Wombat to guide the improvement

**Decide what you can share with the model first.** Guided mode sends your input and summaries of recent turns and action results to the selected host's model service. Exclude credentials and unrelated files. For a local configuration check, go directly to “Check a workspace locally.” See [privacy and local data](../reference/privacy.en.md).

Run `wombat agent --project .` to start a conversation. The default host is Codex. Use `--host claude-code` to select Claude Code and `--model` to select a model. The host must support isolated sessions.

> Check why the monthly report omits its sources. I need to trace each total to the ledger. Keep the current calculation method. Tell me which files you plan to use first.

### Review each action

When you receive a `pendingGate`, check the action, files, model, budget, and diff. If you receive a `reportPath`, you can open the report first. Approve each action separately when you draft a Case, save it, run a trial, or write a change.

| Status and decision | Interactive mode | Single-step mode |
|---|---|---|
| `awaiting_approval`, accept the proposal | `/approve GATE_ID` | `--approve GATE_ID` |
| `awaiting_approval`, reject the proposal | `/reject GATE_ID` | `--reject GATE_ID` |
| `in_progress`, continue an approved batch | `/continue TOKEN` | `--continue TOKEN` |
| `completed`, this turn has ended | Read the reply, ask another question, or enter `/exit` | Read `reply` and `steps` |

Use `pendingGate.gateId` for `GATE_ID` and the latest `continueToken` for `TOKEN`. Each approval applies only to the current action. To change the scope, reject the proposal and then describe the change. Review the proposal again if the approval expires or the materials change.

### Continue a session from a script or plugin

Run `wombat agent step --project . --host codex --input "Check the monthly report task" --json` for one turn. Save the returned `sessionId`. Use the same project, host, and model for later calls. Replace the uppercase placeholders with the actual values.

```sh
wombat agent status --project . --session SESSION_ID --json
wombat agent step --project . --host codex --session SESSION_ID --approve GATE_ID --json
```

Check progress with the first command. Run the second only if the session is waiting for approval and you agree to the action. Use `wombat agent sessions --project . --json` to find a lost session ID.

If the session stops after approval, check its status first. Wombat checks run records and write receipts and saves any confirmed result in the session without repeating the action. If you still see `CHECK_ACTION_STATUS`, the current branch stays paused. Check the original action’s outcome, then use `--session SESSION_ID --branch-from NODE_ID --input "Continue checking"` to branch from an earlier completed node. Branching leaves existing changes in place.

When you approve or continue a batch, you can add `--step-budget-ms 30000`. Wombat pauses between Cases after the time budget expires. The current Case can take more than 30 seconds. If the status is `in_progress`, replace `--approve GATE_ID` with `--continue TOKEN` in the example.

## Check a workspace locally

In the following sections, names such as `check` and `change_review` are values of `params.action`. Run `wombat system api harness --output-schema --json` for the complete request and result formats. Send one JSON object at a time to `wombat system call --json` on standard input.

**For direct calls, confirm the action before you submit it.** Requests to run trials, send materials, or write files proceed without a separate approval prompt.

Replace `/path/to/project` with the absolute project path. This command works in common shells on macOS and Linux.

```sh
printf '%s\n' '{"method":"harness","params":{"action":"check","project":"/path/to/project"}}' | wombat system call --json
```

The check reads project files without running workflow commands. Wombat selects DSH if the project contains a `.dsh` directory or declares DSH in `package.json`. Otherwise, it selects Codex. To check all three hosts, add `"configurationHosts": ["codex", "claude-code", "dsh"]` to `params`.

### Decide what to do with the findings

| Question | Where to look |
|---|---|
| How many issues did the check find? | `summary.totals` covers the entire check. Compare the match count in `summary.matched` with the number of findings in the response, `summary.returned`. |
| Did the scan miss files? | `truncated` indicates a scan limit. See `summary.coverage` for counts. Open `summary.reportPath` for all findings, files read, and documents inspected. |
| What evidence supports a finding? | Call `check_findings` with `checkId`. Filter by relative `path`, `rule`, or `status`. The default includes confirmed issues and unconfirmed findings. Use `findingId` for one finding. |
| Is there a suggested fix? | If a finding has a `changeId`, use `change_review` to inspect the diff. |
| Did the change fix the issue? | Call `recheck` with the original `checkId`. Add `findingId` to check one item. For a full check, `changes` distinguishes new, resolved, removed, open, and unmatched findings. |

### What the check can establish

- **Skill directories.** Wombat checks `skills/` at the project root by default. Add relative paths such as `plugin/skills` to `sourceSkillRoots`. Each source directory supports one level of `<name>/SKILL.md` files. See `coverage` for the directories and exclusions.
- **DSH configuration.** Wombat also checks `.dsh/skills/` and `.agents/skills/`, including Markdown Skills directly in those directories. For duplicate names, the DSH directory takes precedence. The check covers paths in `dsh.bundle.patch` in `package.json`, the YAML list structure, the `scripts.check` entry, and Markdown files in a declared `prompts/` directory. Wombat reads embedded expressions as data. You need host events to verify how the host combined and loaded the configuration.
- **Workflow references.** Wombat resolves relative paths from the Markdown file that contains each link. It follows references to materials that a workflow explicitly uses. For Make, it looks for one literal target in the selected working directory. A dynamic target or an uncertain directory can give an `unconfirmed` result.

See the [plugin guide](plugin.en.md) for the plugin workflow. See the [CLI reference](../reference/cli.en.md) for input and output limits and exit codes.

## Prepare a candidate revision

If the check returned a `changeId`, go directly to review. To propose a change to one workspace `SKILL.md`, call `propose` with the absolute `project` path, relative file `path`, `goal`, and complete new `content`. For an existing file, set `expectedSha256` to the SHA-256 digest of the original. For a new file, set `expectedSha256: null`.

Call `change_review` with `changeId` to see the active revision. Add `revision` to inspect an earlier diff. To revise the candidate, call `propose` with `changeId`, the current `activationVersion`, and complete new `content`. Review the diff again. Saving a candidate leaves the project files unchanged.

### Verify Skill discovery and activation

Call `skill_evaluate` with the candidate's `changeId`, `revision`, and `host`. Use the host's native layout, such as `.agents/skills/<name>/SKILL.md` for Codex. In `files`, list the project-relative paths of relevant instructions, other visible Skills, and dependencies. Both sides use the same materials. For a new Skill, the baseline omits the Skill. For an update, the baseline uses the original text.

Omit `cases` to check discovery alone. To test activation in isolated Codex sessions, specify a fixed `model` and up to 24 requests.

| `kind` | Example request for a monthly report Skill | What to check |
|---|---|---|
| `positive` | Prepare a monthly report from this ledger. | Does the Skill activate when needed? |
| `negative` | Only standardize the headings in this monthly report. | Does a similar request trigger the Skill by mistake? |
| `explicit` | Use the monthly Skill to prepare the report. | Does the host load the named Skill? |

For a description change alone, set `descriptionOnly: true` and leave everything else unchanged. Set `split` to `development` or `holdout`. Reuse the same development requests as you refine the description. Test the selected revision with separate holdout requests.

Results distinguish static discovery, host discovery, and activation for each request. Claude Code and DSH currently support static discovery only. Codex needs a model and native events. Insufficient evidence gives `unconfirmed`. See `reportPath` for the revision's evaluation record. To verify the monthly report, check the actual output.

## Compare two runs with the same ledger

### Define the criteria first

Suppose you checked `ledger.csv` and verified that the monthly total is 12500. You want to improve source citations and preserve the correct total. In `criteria`, use `purpose: "improve"` for citations and `purpose: "preserve"` for the correct total. Keep the reference answer in the criteria and out of the `prompt`.

This request creates a baseline plan for the original instructions. Save the JSON as `plan.json`. Replace the project path, `MODEL_ID`, file names, and expected total. On macOS or Linux, run `wombat system call --json < plan.json`.

```json
{
  "method": "harness",
  "params": {
    "action": "evaluation_plan",
    "mode": "baseline",
    "project": "/path/to/project",
    "target": "AGENTS.md",
    "host": "codex",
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

To reuse a baseline, copy `evaluationId`, `runId`, and `trialId` from `run.baseline` into `baseline`. The task, inputs, scope, host, model, criteria, and time limit per trial must match. Wombat must still be able to verify the original evidence.

### Select the evidence and scope

| Criterion `kind` | Question | Settings |
|---|---|---|
| `artifact` | Did the trial create or change the file? | Specify a relative `path`. Use `expectedSha256` to check the contents. |
| `content` | Does the output meet the requirement? | Supply a `path` and a `rubric`. An independent grader receives the task, the selected text from one trial, and the criteria. |
| `command` | Did the command succeed? | Supply the complete `command` on one line. Codex uses the exact command at the isolated workspace root and its exit event. |

For a blind comparison of text quality, select the file in `blind.path` and the criteria in `blind.dimensions`. Both content review and blind comparison require new or changed UTF-8 text. The limit is 16 KiB per file. Wombat can skip a blind comparison if the text contains identifying information. A preference cannot override a failed requirement.

- **Codex** supports commands and file outputs. Select `AGENTS.md` or `.agents/skills/<name>/SKILL.md` as the baseline target. The default `effectiveScope` is `workspace`. Guided sessions cannot select personal files. To test personal settings too, submit a plan through `wombat system call --json` with `effectiveScope` set to `workspace+user`. List paths relative to your home directory in `userFiles`. You can select `.codex/AGENTS.md`, `.codex/AGENTS.override.md`, or `.codex/skills/<name>/SKILL.md`.
- **Claude Code** supports text comparisons. Configure `ANTHROPIC_API_KEY` and specify the exact model. Select `CLAUDE.md` or `.claude/skills/<name>/SKILL.md`. Use `answer.txt` to check the final answer. Supply UTF-8 files without NUL bytes. Each encoded request must fit in 256 KiB, including the task, files, revision, and JSON formatting. If you see `TEXT_INPUT_UNSUPPORTED`, check the encoding or reduce the input before you create a new plan. The session has no tools. Its results cannot establish command execution or automatic Skill loading.
- **DSH** currently supports static checks.

Use `files` to select the materials the task needs. Use `source.path` and an optional `source.line` to identify a correction. Keep the correction file separate from the execution materials.

### Start, resume, or repeat a run

Check `plan.status` first. If it is `blocked`, examine `capabilityGap`. If it is `ready`, check the number of executions in `specs`, the materials, and the budget. Get approval before you start.

| Task | Action | Identifiers |
|---|---|---|
| Start the first run | `evaluation_run` | `evaluationId` and a new `requestId` |
| Check progress and evidence | `evaluation_status` | `evaluationId` and an optional `runId` for a specific run |
| Finish work after an interruption, cancellation, or recoverable failure | `evaluation_resume` | `evaluationId`, the original `runId`, and a new `requestId` |
| Start a new run after the previous one ends | `evaluation_rerun` | `evaluationId` and a new `requestId` |

If you resend the same request, keep the original `requestId`. Wombat returns the existing run. A resumed run repeats only unfinished trials and trials with invalid evidence. After a cancelled review or blind comparison, Wombat can retry with the saved files. Cancelled sessions count toward the session budget. They do not consume the retry for invalid output. Create a new plan if the materials, candidate, or host conditions change.

## Review the offline report and decide whether to adopt the change

Run `wombat view --project . --evaluation EVALUATION_ID --open` to create and open a local HTML file. Omit `--open` to create the report and print its path. To view another record, change the selection options.

| Record | Options |
|---|---|
| One task run | `--evaluation EVALUATION_ID --run RUN_ID` |
| Exploration history | `--evaluation EVALUATION_ID --run RUN_ID --trial TRIAL_ID` with all three IDs from the original baseline |
| Candidate diff | `--change CHANGE_ID` with an optional `--revision REVISION` |
| Skill activation evaluation | `--skill EVALUATION_ID` |
| Batch regression | `--suite SUITE_RUN_ID` |

Filter for regressions and failures first, then check unconfirmed items. Press J and K to move through the filtered results. Compare the baseline and candidate outputs side by side. Click a review quote to find it in the output. Suppose the original report omitted the sources. If the candidate adds them and keeps the total at 12500, the results are `improved` and `preserved`. If both reports already cite the sources, the improvement criterion gives `baseline_passed`. An output identical to the input copy cannot establish that this trial generated it.

The report shows task and review tokens separately. Review costs zero tokens when no review model ran. If the host reports only individual counters, the page shows those counters. The value `unavailable` indicates missing data.

The page cannot write to your project. If you see an `/approve` command at the top, copy it into the original session only if you agree to the action. Check approval IDs, outputs and diffs for sensitive information before sharing the report.

### Use a receipt to verify or undo a change

1. Check the diff again with `change_review`. To reselect an earlier revision, verify that it has check evidence or valid trial evidence. After approval, call `change_reselect` with the same `changeId`, target `revision`, current `activationVersion`, `reason`, and `requestId`. Repeating the request returns the original selection result.
2. Get separate approval to write the file. Call `change_apply` with the reviewed `changeId`, `revision`, and latest `activationVersion`. To cite a trial, put the candidate's `evaluationId`, `runId`, and `trialId` in `verification`. Supply that revision's `verification` when you reselect or apply an exploration candidate.
3. Save the returned `receiptId`. Use it with `change_recheck` to check the file or with `change_undo` to undo the change. Wombat checks the target and dependencies before a write. It checks the applied content before undo. If there is a conflict, inspect later edits before you proceed.

## Save a task to repeat later

Save a repeatable task as a Case. Group related Cases into a Suite. For example, before you upgrade a model, use last month's ledger to check whether the new model cites the sources and calculates the correct total.

### Save and maintain Cases

- **Save an existing result.** Call `case_save` with `project`, `title`, and the completed task's `fromEvaluationId`. For a Skill activation evaluation, use `fromSkillEvaluationId` instead. Resubmit the original requests and splits in `probes` so that Wombat can verify their digests.
- **Ask a model for a draft.** Confirm the model and the materials you can send. In `case_draft`, use `from_correction` for a correction or failure evidence. Use `from_skill` for the target Skill and selected adjacent Skills. After review, call `case_save` separately to save the draft.
- **Check for input changes.** Browse Cases with `case_list` and inspect one with `case_get`. The default `workspace_ref` tracks workspace files. If a Case becomes `stale`, inspect the files in `stalePaths`. Use `case_refresh` only when you accept the new contents. To keep the original ledger, set `inputMode: "frozen_fixture"` when you save the task Case.
- **Maintain and export Cases.** Supply `project`, `caseId`, and the current `revision` for `case_update`, `case_archive`, or `case_export`. For export, prepare a separate copy in `redacted`. Set `destination` to the absolute path of a new JSON file. After confirmation, supply `confirmed: true`.

### Select a regression mode

Call `suite_plan` with `project`, `host`, and `mode`. Select Cases by `target`, `tags`, or `caseIds`.

| Goal | `mode` | Additional inputs |
|---|---|---|
| Repeat selected tasks | `regression` | A fixed `model` |
| Compare two models with the same Harness | `model_upgrade` | `baselineModel` and `candidateModel` |
| Check whether a shorter Harness loses required behavior | `harness_pruning` | A fixed `model` and the candidate's `changeId` and `revision` |

Check the estimated session count, time limit, and reasons for skipped Cases. Wombat skips stale Cases with `CASE_STALE`. A skipped Case gives no evidence of a regression. After approval, call `suite_run` with `project`, `suiteRunId`, and `requestId`. Check progress with `suite_status`. If the status is `interrupted`, use `suite_resume` with a new `requestId` to resume the same Suite.

## Explore alternatives when you have no candidate

Add `exploration` to the baseline plan. Specify the `goal`, behavior to `preserve`, `directions`, and the limits `maxRounds`, `maxSessions`, and `timeoutMs`. Include at least one improvement criterion and one preservation criterion. The session budget includes baseline and candidate executions and model calls for all roles.

| Direction | When to use it | Evidence |
|---|---|---|
| `invariant` | You need a general rule, such as checking sources before delivery. | Evidence of a baseline failure |
| `domain-specific` | You need a business rule, such as citing a specific ledger column. | An approved correction identified by `source.path` and `source.line` |

After the baseline run, supply `run.baseline` as `baseline` and a `requestId` to `exploration_run`. Each call runs one round. The two directions generate separate proposals and compare them with the same baseline. If both results are conclusive, the composer can recommend the original, one candidate, or a combination. A new combination needs a separate trial.

Use `exploration_status` with `baseline` to inspect the rounds. Check the evidence for each criterion with the candidate's `evaluationId`. Then review the revisions in `recommended`. Keep the original if none qualify.

To continue, select a qualifying candidate from the most recent round that produced one. Set `startFrom` to its `verification` and supply a `reason` and a new `requestId`. Later proposals start from the selected revision. Comparisons still use the original baseline.

If the process exits unexpectedly, check `exploration_status` for `EXPLORATION_WORKER_LOST`. The interrupted round and its sessions count toward the limits. You can continue if the status is `ready`. If no candidate has qualified, start from the baseline with a new request ID. Omit `startFrom` and `reason`.

## Reuse verified lessons in a new task

### Review the evidence before you confirm a practice

Call `reflection` with the candidate trial's `verification`. Use `alternatives` for other candidates compared with the same baseline. Use `feedback` to explain your choice. To review a user correction alone, supply `project`, `source`, `host`, and `model`. Use `reflection_review` with `reflectionId` to inspect the observation, possible cause, proposed test, and limitations. Keep only the analysis if the evidence cannot isolate the effect of a change.

1. Call `lesson_propose` with `project`, `host`, `target`, and the task category `taskKey`. Specify the `topic`, `practice`, `counterexample`, and conditions in `invalidWhen`. Use `dependencies` to lock file versions and `criterion` to suggest an additional check.
2. Supply `source` for a user convention. For a trial observation, include `verification` and the improved `criterionId`. Either can include a `reflectionId` for the same evidence.
3. Call `lesson_review` with `project` and a `lesson` that contains `lessonId` and `revision`. Get separate approval for that revision before you call `lesson_confirm`. To change a practice, refer to the old revision in `previous` and repeat proposal and confirmation. To suspend a revision, supply a `reason` to `lesson_suspend`.

### Test the lesson on a new task

Use `lesson_query` to find confirmed lessons for a workspace, host, target, and task category. Filter by `basis` to select a user `convention`, trial `observation`, or `holdout` result. Ask the user to resolve conflicts. Current instructions take priority.

In `evaluation_plan`, use the same `taskKey` and specify up to four exact revisions in `lessons`. Select one per topic. The plan locks those revisions. The `lessonUses` field records only additional criteria and new practices or components the candidate uses. Applying another revision to the same file does not automatically invalidate a lesson. Undoing a supporting revision does. Create a new plan if a precondition changes.

For example, put next month's ledger at the same path. Generate and test candidates first without lessons and then with only the selected lesson. Use the same new ledger, task, host, and criteria for both. Call `lesson_holdout` with `project`, `lesson`, and the two candidate trial references as `control` and `treatment`, respectively. Wombat proposes a holdout revision only if the added component explains the difference, the target improves, and all requirements pass. Confirm that revision separately.

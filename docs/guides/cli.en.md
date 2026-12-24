# Wombat CLI guide

[中文](cli.md) | English

Suppose the agent calculates the correct totals each month but often omits the sources. How can you tell if new instructions help? Test both versions with the same ledger. Does the revised report cite its sources? Are the totals still correct?

| Your task | Where to start | Does it need a model? |
|---|---|---|
| Check instructions, Skills, Hooks, and workflow references | `wombat diagnose` | No |
| Describe a problem in your current Agent | Ask the Agent to run the Wombat CLI | Yes |
| Review an existing result | `wombat report ID` | No |
| Repeat a task later | Save it with `wombat case save` and run it with `wombat suite run` | Only the run needs a model |

Open a terminal in your project directory. Run `wombat --version` and `wombat --help` first. If the help omits `diagnose` or `view`, check which version your terminal uses. Run `wombat system doctor --json` to check the installation. Run `wombat system update --check` to check for updates. See the [installation guide](installation.en.md) for installation and recovery.

Wombat follows the [terminal and system language](../i18n/product.en.md). Use `wombat --lang en` or `wombat --lang zh` for one invocation. Set `WOMBAT_LANG` to keep a preferred language.

## Run or preview

`improve`, `eval`, `compare` and `suite run` execute by default and can consume model sessions. `--json` only changes the output format. Use `--agent` and `--model` in place of the former `--executor-agent` and `--executor-model`.

- Add `--dry-run` to inspect known inputs, settings and budgets without calling models, running trials or saving a plan. Evaluation previews show why cases will be skipped and exclude them from the session estimate. Execution checks the inputs again. Actual costs can vary.
- For staged automation, use `--save-plan` and then `wombat resume ID`. When the current session needs to provide materials, follow the returned instructions to submit its response.
- References are project specific. Inspect the first issue with `wombat diagnose show D_REF:1` and repair an eligible finding with `wombat improve --from D_REF:1`.
- Review a run with `wombat report R_REF`. Add `--tasks`, `--diff`, `--evidence`, `--usage` or `--details` as needed. Use `wombat report R_REF --html` to save a read-only offline snapshot outside the project. Check the recommendation and regressed rounds first. A command reference locates a changed line without proving causation. If the diff report gives a short change reference, use `wombat report C_REF --evidence` to return to the associated run. Test a revision with `wombat compare --suite NAME --change C_REF --agent codex --model MODEL`.
- After reviewing the diff, use `wombat apply C_REF` to write the change and `wombat undo U_REF` to undo it. Both support `--dry-run`. Replace example references with the printed values. Scripts can read `references`.

## Start in the current Agent

Ask an Agent with shell access to use the Wombat CLI to check the monthly report process. Identify the report, the source references it must include, and the totals that must stay correct. Review which materials, model services, and budget a trial would use. See [local data and model calls](../reference/privacy.en.md).

From another directory, use `--project PATH` to select the project. Select the original project for review, apply and undo. The caller controls authorization. A trusted launcher can restrict the child process with environment variables. Task files cannot grant permissions.

- `WOMBAT_ALLOWED_EFFECTS` accepts a comma-separated list of `read,asset,model,execute,write,export`. Use `read` for checks and `read,asset` to start or resume a Rules repair. Apply and undo also require `write`.
- `WOMBAT_ALLOWED_MODELS` accepts comma-separated model IDs. Include the selected execution, improvement and review models.
- `WOMBAT_MAX_SESSIONS` sets a positive integer limit on the session budget. Resume checks the frozen plan and current limits. After `POLICY_DENIED`, reduce the scope or create a new plan. If the Agent can change the environment, enforce restrictions in the host or operating system.

Use `wombat diagnose` in the project directory for a local inspection. Add `--agent codex` to narrow the scope or `--json` to read the summary and structured result in `data`. This check runs without a model. Use `wombat view CHECK_ID:FINDING_ID` to inspect the evidence. Run `wombat improve --from CHECK_ID:FINDING_ID` to request a candidate. Rules rechecks it in isolation and leaves the workspace unchanged.

In a Skill, use `Working directory: app/` to specify a path from the project root. A `cd app` command affects only its shell block. A variable in the directory leaves the result unconfirmed. Static checks can read shared instructions and Skills through links inside the project. Check the exclusions for broken links, loops or targets outside the project. Links grant no write access.

If `hook.target` reports that a Codex Hook depends on `CLAUDE_PROJECT_DIR`, supply the project root explicitly or use `git rev-parse --show-toplevel` inside a Git worktree. Test the Hook in its host. The check does not run it.

## Start with one comparison

Place the ledger `ledger.txt` and the full candidate instructions `next.md` at the project root. A file passed to `--change` replaces the Agent entry in the trial. For a registered revision, use `--change CHANGE_ID` to compare all its files. Replace `MODEL` with an available model. Substitute the IDs returned at each step. The suite example needs a second saved case.

```sh
wombat compare --task "Write report.txt" --input ledger.txt --change next.md --expect "Cite the ledger" --preserve "Keep totals" --agent codex --model MODEL
wombat report EVALUATION_ID --usage
wombat case save --from EVALUATION_ID --name monthly
wombat case list --fields id,title,status --jsonl
wombat suite create reports --cases CASE_ID,OTHER_ID
wombat suite run reports --agent codex --model MODEL --trial-timeout-ms 120000 --timeout-ms 600000
wombat suite results SUITE_RUN_ID --failed
wombat suite diff FIRST_ID SECOND_ID
```

`compare`, `eval` and `suite run` allow 120 seconds per trial by default. Set `--trial-timeout-ms` to 1000 through 300000 milliseconds. The Suite limit defaults to 300 seconds. Set `--timeout-ms` up to 1800000 milliseconds. The trial limit must fit the total budget. A shorter total budget also caps the default trial limit.

A trial timeout returns `EVALUATION_TIMEOUT` and a nonzero exit code. If `next.operation` is `resume`, use `wombat resume ID` with the original ID. Wombat reuses completed trials with intact evidence. Plan again if the session, attempt or time budget is exhausted. `wombat report ID --usage --json` includes failures and retries. When counts are missing, the total is `unavailable` and `observedSubtotal` includes only reported counts.

Alternatively, run `wombat compare --file monthly.yaml --agent codex --model MODEL`. JSON accepts the same fields. Paths are relative to the project root. Choose one input method per field. Natural-language criteria review `report.txt` by default. Use `--artifact` to select another deliverable. Omit text criteria to check existence alone or use `--check "make test"` for command evidence.

Use `--artifact FILE --artifact-sha256 HASH` to check exact file bytes. Command and artifact checks need no model review. A successful `cd app && npm test` proves both commands succeeded. A pipeline, an alternative with `||` or a command before a semicolon can leave a step unconfirmed. If a required command or artifact check fails, Wombat skips content and blind reviews for that candidate. Paired baselines retain content review.

```yaml
name: monthly
task: Write report.txt
inputs: [ledger.txt]
target: AGENTS.md
change: next.md
artifact: report.txt
expect: Cite the ledger
preserve: Keep totals
```

`wombat task import` takes a file containing only `task` and `inputs`. Inspect records with `task list` and `task show ID`. For `case save --file` omit `change` from the example. Use `case show ID` to inspect a revision. Both this command and `case list` show `health` and `stalePaths`. Compare an existing candidate with `compare --case CASE_ID --change CHANGE_ID` and an execution model.

Only comparisons with a saved case or suite accept `--repetitions` for 1, 3 or 5 rounds. For example, run `wombat compare --suite api-checks --change CHANGE_ID --agent codex --model MODEL --repetitions 3 --dry-run` to preview the scope. For one case, replace `--suite api-checks` with `--case CASE_ID`. Remove `--dry-run` when ready to execute.

Use `lesson suggest --from EVALUATION_ID` to propose an evidence-backed practice. See `--help` for the topic, practice, counterexample and invalidation condition. To record a convention use `--source FILE --target AGENTS.md`. Inspect it with `lesson list` and `lesson review ID`, then use `lesson confirm ID --revision HASH`. Run two comparisons on independent material with the same `--task-key`. Only the treatment uses `--lesson ID --lesson-revision HASH`. Use `lesson test ID --revision HASH --control CONTROL --treatment TREATMENT` to check both evaluations. Confirmation alone does not establish transfer.

Both groups can use the same `--change next.md`. For the treatment, add `--lesson ID --lesson-revision HASH --apply-lesson` to `compare`. This appends the confirmed instruction to the trial candidate only. The project and input file stay unchanged. This option requires a file instead of a registered revision. In `report EVALUATION_ID --json`, `lessons[].application` shows `reference` for a citation, `criterion` for an added check or `candidate` for a new instruction. Transfer requires a verified component and independent material. If `lesson test` returns `improved`, confirm the new revision separately.

After a rerun, specify the run. Use `--run RUN_ID` with `status`, `resume`, `report`, `case save --from` and `lesson suggest --from`. Use `--run-id` with `eval status`, or `--from-run-id` with `case create` and `case draft`. For `lesson test`, specify each reference as `EVALUATION_ID:RUN_ID`.

Use `report ID` to see the pass rate. Use `--json` for structured results. The rate counts conclusive required criteria for tasks and conclusive probes for Skills. Details still show optional criteria. With no verdicts the rate is `N/A` or JSON `null`. Use `suite results ID --failed` to find failures and execution errors. A row with insufficient evidence prevents `suite diff`.

The minimum suite budget covers one complete repetition of the first runnable case, including paired trials and required reviews. The estimate also includes later cases, repetitions and review retries. Planning fails below the minimum. A budget below the estimate can trigger `INSUFFICIENT_BUDGET` and leave work unfinished. The last `--jsonl` line gives matched and returned counts and completeness. A missing final line means interrupted output.

## Choose an improvement mode

Use Suggest to simplify instructions. It asks the current session for a proposal by default. It needs no Case or execution model. The Codex option below only selects the instruction layout. Use `--correction FILE` or `--task TASK_ID` to authorize a correction or task. For an isolated session, specify `--improver-model MODEL`.

```sh
wombat improve "Simplify repeated instructions" AGENTS.md --agent codex --json
```

For a nested instruction file, run from the project root with `docs/AGENTS.md`. Relative links start in the directory of the referring file and can reach other directories in the project. If a required file changes before submission, start a new proposal.

When Suggest only targets companion files such as a Hook or Skill, a dependency gap confined to the read-only entry appears as `CONTEXT_DEPENDENCY` in `data.preview.editScope.gaps`. The proposal can proceed. If an edit target also needs that dependency, Wombat stops. If the read-only entry has too many dependencies, Suggest reports limited coverage and checks companion files separately. It stops if those files exceed the limit or depend on that entry. With `--json`, see `data.dependency` for the source, line if known, permitted dependency path, and reason. Restore the file or correct the reference and plan again. Quick and Full still require verification of all trial dependencies.

Read the new task at `data.handoff.inputPath` every time. Read the role instructions at `data.handoff.contractPath`. Skip that read only if the complete text matching `data.handoff.contractSha256` remains in context. Read it again in a new session or after compaction if uncertain. Read the task and current Harness indexes first, then follow the evidence references as needed. Resolve `file` relative to `evidence/`. After submission, see `data.attempts` for the rationale and suggested check. Behavior remains unverified. The workspace stays unchanged.

With a repeatable Case, `wombat improve` defaults to Quick for one baseline and one candidate trial. See `data.observations` for changes in deterministic checks. Unreviewed quality criteria remain unconfirmed. Select `--mode full`, or supply `--steps` or `--strategy` without a mode, to probe both directions, compose a candidate, test it independently and select a delivery. No mode applies the revision automatically.

Run `wombat report EXPLORATION_ID --usage --json` to inspect `data.usage.tokens` for this exploration. See `roles` for each role. Compare `total.uncached` and `total.cacheHitRate` for uncached input and the input-weighted hit rate. Missing counters omit the corresponding metrics. Zero input has no hit rate. Each actual retry counts once. Reused baselines and candidates incur no new calls. `currentSessionCalls` counts submissions from the current conversation separately. Host usage is unknown. Evaluation and Suite reports show execution and review usage under `data.usage.execution` and `data.usage.overhead` respectively.

```sh
wombat improve "Cite sources" --mode quick --case CASE_ID --agent codex --model MODEL
wombat improve "Cite sources" --mode full --reuse EXPLORATION_ID --case CASE_ID --agent codex --model MODEL
wombat improve "Cite sources" AGENTS.md .agents/skills/monthly/SKILL.md .agents/skills/monthly/scripts/check.py --mode full --case CASE_ID --agent codex --model MODEL
```

Suggest, Quick and Full accept the same files in any order. List only the project-relative paths to edit or create after the goal. To change just the script, list only its path. The Case entry and dependencies stay read-only unless listed. The tree can contain up to eight files including its entry. A script in the trial directory does not prove that it ran.

Omit the paths to let Wombat suggest files from the Agent layout. Use `--save-plan` to check each action, reason, component, trial limit, read-only dependency and the budget before you resume. If the choice is ambiguous or the list needs changes, plan again with explicit paths. Resuming or changing modes keeps the original scope.

To change modes, start a linked exploration with `data.explorationId` from the completed run. Alternatively, use `--baseline-file FILE` with a JSON file containing the complete baseline reference. Wombat checks the conditions and originals and counts only new sessions. Omit reuse options for fresh execution.

In Suggest and Quick, select `--direction invariant` for process changes or `--direction domain-specific` for domain practices. To test a Suggest revision directly, set `--preserve` to the same checks as the Case when proposing it. Keep the goal, direction, bindings and authorized materials unchanged. Changes to the evidence supplied to the proposer require a new proposal.

## Start from a saved task

Try `wombat eval "Monthly report" --agent codex --model MODEL` with your execution model. Use `--case CASE_ID` to select a specific task or `--suite SUITE_ID` for a regression suite. If several tasks match, select one from the list.

```sh
wombat improve "Cite sources in the monthly report" --case CASE_ID --agent codex --model MODEL --domain office --category doc-ops --strategy sequential --steps 1
wombat status ID
```

Harness² uses `general` by default. Choose a built-in domain with `--domain code|web|office` and optionally add a [category](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md) such as `--category doc-ops`. Unknown domains cause an error. Unmatched categories use the domain base alone. Resuming keeps the original selection.

Choose separate proposal and review models with `--improver-model` and `--reviewer-model`. Use the run ID to check progress or continue. Use `--json` for a structured summary and the next step.

**Choose an Agent and model for each role**

Use `wombat agents` to check availability and capabilities. Use `wombat models --agent codex` to find model IDs, reasoning efforts and Fast support. An unknown value means the Agent did not confirm the option. These queries run no tasks. Replace the example IDs below with available models.

Check installation and sign-in with `wombat agents --json`. Agents that support this check return `login`. Native accounts report `signed_in` or `signed_out`. Explicit settings report `api_key` or `gateway`. An inconclusive check returns `unknown`. List models with `wombat models --agent dsh` or `wombat models --agent codex`. Only a successful call confirms that a model works.

On macOS, sign in to the DeepSeek Harness desktop app and select `deepseek-account/deepseek-flash`. To use a trusted local gateway, set `WOMBAT_DSH_MODEL_GATEWAY` to its address, such as `http://127.0.0.1:8080`, and select `deepseek-official/deepseek-flash`. The gateway must serve `/models` with `api_capabilities.anthropic_messages` and forward `/v1/messages`. DSH enables native file tools and Bash. Web tools stay disabled. Select an Agent with read-only sessions for improvement and review.

Codex uses `CODEX_API_KEY` or `OPENAI_API_KEY` first. Without a key, Wombat can use a file-based ChatGPT login through the signature-verified Codex executable in the macOS ChatGPT app. The native service gets a temporary read-only reference during startup. Wombat removes it before it sends the task. Do not link login files yourself.

Antigravity runs through the local `agy` executable (or `WOMBAT_ANTIGRAVITY_BIN`) and supports `wombat diagnose --agent antigravity`, `wombat models --agent antigravity`, isolated trials and read-only review sessions. Isolated sessions use `WOMBAT_ANTIGRAVITY_MODEL_GATEWAY` or `GEMINI_API_KEY` first, always pass `--sandbox` with session-scoped `--settings` and never pass `--dangerously-skip-permissions`.

For `compare` and `case save`, repeat `--requires` for each required tool, for example `--requires python3 --requires pdftotext`. In a definition file, use `requires: [python3, pdftotext]`. A PDF input alone does not require Poppler. Local checks, mounts and fingerprints only declared tools. A missing tool blocks the affected task or Case before the task model starts. Check the path and execute permission. If a required tool or permission changes, create a new plan and rerun the baseline.

On macOS, Local looks for the requested commands (`python`, `python3`, `pdftotext` or `pdfinfo`) in `/opt/homebrew/bin` and `/usr/local/bin`. For Python it also checks `~/.local/share/uv/python`. To override a path, set `WOMBAT_TOOLS` in the calling process, for example `{"python3":"/opt/homebrew/bin/python3.12"}`. This setting alone grants no access. An invalid override for a required tool blocks execution. Task commands run offline by default and can write only to the trial copy and its private temporary directory.

```sh
wombat improve "Cite sources in the monthly report" --mode full --case CASE_ID --agent codex \
  --model EXECUTOR --executor-effort medium --executor-fast \
  --improver-agent codex --improver-model IMPROVER --improver-effort high --improver-fast \
  --reviewer-agent codex --reviewer-model REVIEWER --reviewer-effort medium
```

The executing Agent determines the Harness layout. The example runs execution and improvement in Fast mode and reviews separately. An unspecified role inherits the execution settings. A different Agent requires its own model. Changing the Agent or model resets unspecified effort and speed. Use `--reviewer-speed fast` for Fast review. If an option cannot be confirmed, check the affected role and create a new plan. With `--improver-agent current`, omit all other improver options. Standalone `wombat eval` needs no improver.

Scripts can use `wombat agents --json` and `wombat models --agent codex --json`. Resume preserves the selected roles and settings.

For the current session, follow the handoff references to the role instructions and evidence. Save the reply in a JSON file outside the project. Replace `RESULT.json` in `next.arguments` with that path. Pass `next.action` and the argument array to `wombat`. Keep all returned arguments. Do not join the text into a shell command. Use `status ID --json` to get the next step.

Full returns the delivery after selection. The terminal lists the files and archive locations. Use `wombat status ID --json` to inspect `data.selection.artifacts`. Each `path` names the requested file. The `storedPath` points to its local archive copy.

To check a suite, run `wombat eval --suite SUITE_ID --agent codex --model MODEL --repetitions 3` separately. Choose 1, 3 or 5 repetitions. The results leave the selected files unchanged.

In another terminal, check the run with `wombat status ID` before choosing a command.

| Command | What happens to work in progress | Can I resume? |
|---|---|---|
| `wombat pause ID` | Finish the current call and pause before dispatching another. | Yes |
| `wombat cancel ID` | Request immediate cancellation of in-flight calls and keep completed results. | Yes |
| `wombat stop ID` | End a running or paused task and keep existing results. | No |

Check status again to confirm the change. To continue a paused run, use `wombat resume ID`. Elapsed time and spent sessions still count against the budget.

For Agents with a per-request time limit, use `wombat resume ID --step-budget-ms 150000 --json` for a 150-second window. Continue with `wombat resume ID --continue TOKEN --step-budget-ms 150000 --json` only when `status` is `in_progress`, `next.operation` is `resume` and `next.continueToken` is present. Poll while work is running. If one call and cleanup cannot fit, increase the window and resume manually. The terminal follows these continuations automatically without `--json`.

## Check a workspace locally

Use `wombat diagnose` to see the project, working directory, host and discovered assets such as instructions and Skills. Repeat `--skill-root`, `--agent` and `--rule` as needed. Discovery cannot prove loading or execution. See `data.environment` even if there are no issues. Export a local read-only snapshot with `wombat report D_REF --html`. If export is unavailable, use `wombat diagnose issues D_REF` to read the saved results.

The default scan is local. Run a new diagnosis before you query or repair a finding from the former Rules plugin. Its check IDs are invalid in Diagnosis. Find the static result in `data.check` and the report ID in `data.diagnosisId`. Review up to three issues in order of severity and affected task count. Use `diagnose issues` with the returned `--cursor` to continue. Details use saved evidence only.

Codex separates command results from wrapper success when a structured inner result is available. Inspect `calls`, `knownResults`, `eligible` and `attributed` in `data.history.tasks`. A task can finish after a failed operation. A later state query is a follow-up, not a successful retry. `turnTokens` counts observed usage for the turn. Only measured usage for failed steps contributes to issue cost.

With history selected, the first page gives at most one priority in `data.priority`. For `selected`, use `focus.issueId` to inspect the example. If `verifyFirst` is true, repeat the check before changing the project. The other states are `none` for no priority change in the tasks checked, `insufficient` for missing evidence and `no_history` for no completed tasks to assess. Success after a switch between test commands is a reason to compare their coverage.

`data.overview` separates findings, items for review and other execution records. Use `wombat diagnose issues <id>` to inspect the records collapsed in the initial summary. A review item can concern a delivery result even when no Harness change is warranted. Check the failed verification, passing subset and reply against current guidance. Repeated reads, host errors and a switch between commands alone do not justify editing the workspace.

With `--model`, the model can inspect related instructions, Skills, hooks, workflow scripts and guides on demand. See `data.history.tasks[].inspections` for implementation checks. If `data.priority.focus.kind` is `investigate`, use `wombat diagnose show <ref>` to see the proposed change and behavior to preserve. Test the original task and a control first. The current implementation cannot prove which version a past task used.

Read `diagnose show` for steps, current configuration leads, suggestions and verification. A lead cannot prove historical use. A matching npm lifecycle record can identify a script fragment. Different task goals can share a symptom without establishing a common cause or a frequency. Check `analysis.skipped` for executions without usable evidence and `analysis.uncovered` for incomplete reviews. Missing model context or independent acceptance remains a gap even when all calls have known results.

The current Agent can explain visible evidence. With permission, use `wombat diagnose review ID --agent AGENT --execution HASH --delegate --json`. Give each role a fresh read-only subagent. Return its answer with the same selection and `--reply FILE`. If delegation is unavailable, leave it pending. The returned `diagnosisId` opens a separate report. `wombat eval review` reviews a comparison. `wombat reflection create --current` uses the current Agent.

For a saved instruction revision see `wombat trial --help`. Run `wombat trial preview --plan FILE --json` with scope `once` for the original task or `reuse` for the original and a protected adjacent task. An optional third task needs `forbiddenCommands`. Bind `start` to the preview hash. Only an authorized `next` with the current ticket starts a session. After interruption check `status` first. Use `find` with a goal or target and `wombat report` to reopen results. Apply and undo require separate approval.

History diagnosis compares tasks locally before any model calls. `analysis.shortlist` lists the number of distinct tasks considered, the number with leads and up to three picks. Check each reason, step and related source. The task count for each pick describes a similar signal. Check actual coverage in `analysis.reviewed` for host reviews and `analysis.investigations` for model analysis.

After you select history, see `data.behavior` for explicit requirements that the records can verify. Counts refer to distinct tasks. Unknowns are separate. A successful exit does not prove that the final delivery met the requirements. Correction counts include only explicit reminders linked to the original requirement. Time and usage for failed steps describe observed costs only.

To check behavior after a write, add `--receipt RECEIPT_ID` to a diagnosis with `--history` or `--source-ref`. Wombat checks the receipt and files in the current project. See `data.behavior.followUp`. Only later tasks with comparable requirements and evidence of use of the same version count. Recurrence is unknown if an old receipt has no write time, the version is uncertain or the goal cannot be matched.

With `--history` and `--model`, the default investigation follows the local shortlist in order. An empty shortlist starts no model. With `--source-ref`, the default is to investigate each eligible execution. Specify `--mode full` to investigate executions directly. With explicit `--mode selective`, Wombat reserves sessions for the shortlist first. It can use remaining sessions to screen batches of up to 32 executions. Successful tasks are eligible. Skip executions without a known result, effect or verdict.

Each investigation reuses one read-only Codex thread for up to six turns by default, including the answer. Use `--max-turns` up to 20. A provider without continuation stops if another turn is needed. The default analysis deadline is 90 seconds. Optional `--max-tokens` and `--task-tokens` stop new work after reported total or per-inquiry usage reaches the threshold or becomes unavailable. A turn can exceed the threshold. Check `analysis.investigations` for turns, evidence reads and stop reasons.

Select one Agent for history. Use `--history 30d` for tasks that ended in the last 30 days. Alternatively, repeat `--source-ref` for files under the Agent session directory. Append `#1` to select only the first excerpt. Claude Code excerpts and DSH records without a reliable end time do not count as complete tasks. Check exclusions and gaps. Only `--model MODEL` sends filtered steps and results to read-only sessions. The default limit is one session. Set the limit with `--sessions`. Even if you specify a higher value, Wombat uses at most 100 sessions. Use `--dry-run` to check the limit without reading history.

For Claude Code, select records explicitly. Within a session, a time window counts only ended tasks with clear boundaries. `EXPECTATION_UNCONFIRMED` means a call failed but its relation to the request is unclear. Check `unconfirmedFailures` in `data.history.tasks` and inspect `data.history.excluded` before assessing coverage.

For a completed trial, use `--source-ref trial:EVALUATION_ID:RUN_ID:TRIAL_ID:ASSESSMENT_ID` with the original project and Agent. Copy the IDs from the evaluation result. Trials count separately from task history. Use `diagnose show DIAGNOSIS_ID:FLAW_ID` to read the saved evidence for a shared cause.

`draft` verifies the sources and previews a Case without saving it. Select evidence again if materials change. A static recheck cannot prove that a behavior changed. For `--from-issue`, specify a goal, files and mode. Quick and Full also require a separate Case and execution model.

```sh
wombat diagnose --agent codex --history 30d
wombat diagnose --agent codex --source-ref 'session.jsonl#1'
wombat diagnose issues DIAGNOSIS_ID
wombat diagnose show DIAGNOSIS_ID:ISSUE_ID
wombat diagnose draft DIAGNOSIS_ID:ISSUE_ID
wombat improve "Verify changes" AGENTS.md --from-issue DIAGNOSIS_ID:ISSUE_ID --mode suggest --agent codex
wombat diagnose --project . --skill-root skills --agent codex --json
wombat diagnose findings --check-id CHECK_ID --status issue --json
wombat view CHECK_ID:FINDING_ID
wombat improve --from CHECK_ID:FINDING_ID
wombat diagnose recheck --check-id CHECK_ID --finding-id FINDING_ID --json
```

`diagnose findings` reads saved evidence. `diagnose recheck` inspects the workspace again. Check the evidence and report for unconfirmed results, excluded paths and truncation. An empty issue list cannot establish that every configuration is active.

## Review, apply and undo

Review an existing candidate directly. To propose a revision manually, give `change propose` the full replacement file and the original SHA-256. Use `--expected-sha256 absent` for a new file. Replace IDs and versions with the values returned by the preceding step.

```sh
wombat change propose --path AGENTS.md --expected-sha256 SHA256 --content-file next.md --goal "Cite the ledger" --json
wombat change review --change-id CHANGE_ID --revision REVISION --json
wombat apply CHANGE_ID --revision REVISION --activation-version VERSION
wombat change recheck --receipt-id RECEIPT_ID --json
wombat undo RECEIPT_ID
```

Explicit apply and undo commands write to the project. A runnable exploration revision also requires `--evaluation ID --run RUN_ID --assessment ID`. Before you apply, use `change review` to check the revision and activation version. Review changes and dependencies again after `CHANGE_CONFLICT`.

For Quick or Full trials on macOS, list each editable component path after the goal. Define a subagent in `sub_agents/checker/AGENT.md`. In the standing instructions, specify when to delegate and wait for its result.

- Codex supports synchronous command Hooks in `.codex/hooks.json`. You can also define a role in `.codex/agents/checker.toml`.
- For DSH trials, Wombat reads declarations from `.dsh/hooks.json`. Only synchronous `PostToolUse` commands are supported. Set `matcher` to a tool name such as `Bash` or to `*`. Commands read event JSON from standard input and send feedback to standard output. Include `description` in the YAML frontmatter of the role file. The optional `name` must match the role. Specify a call to `delegate_checker` with the complete assignment in `prompt`. The tool waits for the subagent to finish. DSH does not automatically load these two files outside Wombat.

Check `trace.harness.companions` in the trial. If a changed component has no completion evidence, the trial fails with `COMPONENT_UNCONFIRMED`. Check the event matcher and role name before you retry.

If `change review` lists `unverifiedPaths`, the revision could not run. Review the entire diff, including commands that Hooks can run in later sessions. Only for this case, use `--reviewed-tree-sha256 HASH` with `change apply` to accept the set. Copy `treeSha256` from the review. Keep the receipt for `wombat undo RECEIPT_ID`.

## Read details and manage records

Use subcommand `--help` to find accepted inputs. Common task commands with `--json` return a summary and `data`. The detail commands below can return full records directly. Each output is limited to 2 MiB. Filter by ID for more evidence.

```sh
wombat case search --tag monthly --json
wombat case inspect --case-id CASE_ID --json
wombat case update --case-id CASE_ID --revision REVISION --title "Monthly sources"
wombat case refresh --case-id CASE_ID --revision REVISION
wombat case archive --case-id CASE_ID --revision REVISION
wombat suite status --suite-run-id SUITE_RUN_ID --json
wombat suite summarize --suite-run-id SUITE_RUN_ID --reduction all --json
wombat eval status --evaluation-id EVALUATION_ID --run-id RUN_ID --json
wombat report EVALUATION_ID --run RUN_ID --json
```

Use `suite summarize` on a completed or stopped paired suite. `mean` averages the repetitions of each case. `all` checks whether every repetition passed. The command verifies the saved evidence and returns a new `suiteRunId`. It does not run tasks or call a model. Missing pairs stay unconfirmed.

Read the current revision before each edit. `case refresh` updates the material snapshot. `case archive` removes a case from ordinary selection. `case export` writes the selected revision unchanged to the new file specified by `--destination`.

## Independent verification and reflection

Use `skill evaluate` to distinguish natural activation, false triggers and explicit loading. `eval rescore` grades existing trial evidence again and may consume model budget. `reflection review` reads a reflection. `lesson suspend` suspends reuse of a specific revision.

```sh
wombat skill evaluate --help
wombat eval assessment --reference-file trial.json --json
wombat eval rescore --reference-file trial.json --json
wombat reflection review --reflection-id REFLECTION_ID --json
wombat lesson suspend --lesson-file lesson.json --reason "Changed workflow"
wombat explore status --baseline-file baseline.json --json
```

`trial.json` and `baseline.json` contain just `evaluationId`, `runId`, `trialId` and `assessmentId` from one trial. `lesson.json` contains just `lessonId` and `revision`. Each named file supplies one value and cannot choose an operation or grant authority. `--content-file` reads plain text.

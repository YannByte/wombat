# Check RSI with WorkBuddy-Bench

[中文](workbuddy.md) | English

Check task quality first. For each valid pair, `delta` is the score of the delivery that Wombat selected minus the original score. Both sides use the same execution model, reasoning effort, inputs and scoring rules. The baseline adds no instructions. Check `meanDelta`, the change in full pass rate and the number of regressions. A fallback reuses the original delivery and has a zero delta. If `newRevisionPairs` is zero, the experiment did not measure a new revision.

The default `single-rsi` group measures automatic selection after one round, including unchanged tasks. To test [automatic repair after rejection](../guides/cli.en.md), add `--group multi-rsi` when you freeze the plan. The limits per task increase from 1 round, 12 sessions and 10 minutes to 2 rounds, 18 sessions and 15 minutes. Both groups use the same time limit per trial. Final scoring starts only after Wombat seals the selection. Report quality and extra cost separately for each group.

To measure the first instruction revision separately, use `--set development --task <task ID> --group first-proposal`. After the original run, the improver drafts the first `AGENTS.md` from the public task alone. Wombat freezes this revision, repeats the task with the same inputs and then scores both deliveries. This control retains negative differences. Keep it separate from the automatic selection mean.

## Preview tasks offline

Check the [WorkBuddy-Bench license and data source](../decisions/REFERENCES.md). Where the license permits use, put the original Office v1.0 archive at `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz`. The runner checks SHA-256 before extraction. Keep the experiment data, raw replies and deliverables in this cache directory. Do not commit them.

```sh
corepack pnpm build
corepack pnpm benchmark:workbuddy -- plan --suite office --agent codex --model gpt-6.1-terra --effort medium
```

The default preview selects three development tasks. Check the tasks, budgets and both model configurations. Use `--effort low,medium,high` for separate plans. Pass the [YAML configuration from the decision](../decisions/proposed/process/2026-12-12-workbuddy-benchmark.en.md) with `--config <file>`. Use `--model` and `--effort` for the executor. Use `--improver-model` and `--improver-effort` for the improver. The improver defaults to Codex with `gpt-6.1-terra` and `high`. You cannot run a plan with status `preview`.

Use `--speed fast` to request the priority service tier for each Codex role. A missing or different tier in the thread receipt blocks the comparison. The runner cannot select the speed of the current conversation.

## Run development tasks on macOS

Use `--suite office`, `--suite code` or `--suite web` with `--set development` to select half the tasks in each archive by category. The three sets contain 25, 40 and 35 tasks respectively. Put the matching v1.0 archive in the same cache directory. Code and Web require local Codex roles. Code uses the upstream rule scripts. The local Python environment can lack repository dependencies. Treat such failures as unscored.

The Web plan uses a separate read-only Codex session with the configured improver model after selection. It inspects only the public task and sealed files. It rates coverage, correctness, edge cases, usability and integration from 0 to 2 each. Each rating requires a matching file excerpt. The sum divided by 10 is a static development estimate. Keep it separate from WorkBuddy scores. It cannot verify rendering or browser interactions.

Use a signed-in Codex CLI, Python 3.12 and the system `sandbox-exec` tool. Create a dedicated environment outside the repository before the first run. The executor uses restricted local tools in a temporary workspace. The Agent uses the local login and global instructions. The offline judge maps paths to temporary copies in a sandbox. Keep these development results separate from container scores.

```sh
VENV="$HOME/.cache/wombat/workbuddy/office-venv"
python3.12 -m venv "$VENV"
"$VENV/bin/python" -m pip install pytest==8.3.4 PyYAML==6.0.2 pymupdf==1.25.5 openpyxl==3.1.5 pandas==2.2.3 Pillow==11.2.1 beautifulsoup4==4.13.4 pdfplumber==0.11.6 python-docx==1.1.2 python-pptx==1.0.2
corepack pnpm benchmark:workbuddy -- plan --runtime local --agent codex --model gpt-6.1-terra --effort medium --improver-model gpt-6.3-astra --improver-effort high --speed fast
```

Office and Web share `office-venv`. For local Office PDF tasks, you can put a standalone `pdftotext` in the adjacent `pdf-tools/bin` directory. Keep its supporting files under `pdf-tools`. The runner checks the directory fingerprint and rejects symbolic links.

Code uses a separate `code-venv`. Create it with `python3.12 -m venv "$HOME/.cache/wombat/workbuddy/code-venv"` and install the test dependencies at the versions specified by the task repository. Freeze a new plan after changes to Python packages. Run tasks separately if they need incompatible versions.

For one task, add `--set development --task <task ID>` to the plan command. Replace the two improver model options with `--improver current` to use the current conversation for reviews and proposals. The runner does not read the conversation or infer its model, effort or token usage. Use a conversation that has not seen the scoring materials for this task.

At `awaiting review`, ask the current conversation to read the public evidence from the first command. Have it produce the JSON result specified by `contract` and submit it. Set `KEY` to the current request's `key`. Supply only the result value. Repeat for each request. The runner reuses verified calls. Keep temporary result files outside the repository.

```sh
corepack pnpm benchmark:workbuddy -- review --plan "$PLAN"
corepack pnpm benchmark:workbuddy -- resume --plan "$PLAN" --answer "$KEY" < result.json
```

## Evaluate in Docker

Set `WORKBUDDY_SOURCE` to a verified clean upstream checkout. Set `NETWORK` to the name of a dedicated internal Docker network. Permit access only to a trusted Responses API gateway at `http://gateway:8080/v1`. Keep credentials at the gateway. Disable web search and general proxy forwarding. Confirm that the service can process the task data. Keep credentials, personal settings and extra task materials out of the image and mounts.

```sh
docker build --build-context workbuddy="$WORKBUDDY_SOURCE" -t wombat-office benchmarks/workbuddy
corepack pnpm benchmark:workbuddy -- doctor --agent codex --model gpt-6.1-terra --effort medium --image wombat-office --network "$NETWORK"
corepack pnpm benchmark:workbuddy -- plan --agent codex --model gpt-6.1-terra --effort medium --image wombat-office --network "$NETWORK"
```

`doctor` checks the image, network, Agent model list and ephemeral thread settings without starting inference. After a second check, `plan` returns `frozen` and a fingerprint. Check the target environment if a model is missing, an effort is unsupported or a receipt differs. Freeze a new plan after changes to the image, network, code or configuration.

## Run and resume

Set `PLAN` to the returned fingerprint. Execution consumes model quota. Check the three development tasks first. Use `--set development` or `--set holdout` for a larger plan. Each of three holdout orders contains 25 tasks.

```sh
corepack pnpm benchmark:workbuddy -- run --plan "$PLAN" --jobs 4
corepack pnpm benchmark:workbuddy -- report --plan "$PLAN"
```

Use `--jobs 1` to `--jobs 8` with `run` or `resume`. The default is one. Each worker has a separate engine data directory. Each pair keeps its execution, selection and scoring in sequence. Use one job when the current conversation supplies reviews.

After an interruption, use `corepack pnpm benchmark:workbuddy -- resume --plan "$PLAN"`. The runner reuses recorded calls with matching inputs. On resume, the runner retries only sealed deliveries with missing scores. Each delivery has at most two scoring attempts. A review answer does not retry scores for other tasks. The offline report shows both scores, fallback reasons and usage by role for each task. The mean includes zero scores. Missing scores appear separately. Compare `paired` and `planned` before you interpret the mean.

Check `summary.scoring` for the internal reviewer (`internal`), the final scoring configuration (`external`) and the call count per internal role (`roleCalls`). An `unknown` entry means a call has no role record. See each task’s `evidence` for observed models and reasoning effort. The internal reviewer and proposer use the improver configuration in separate sessions.

Use `proposals`, `candidateExecutions` and `adopted` to distinguish generated, tested and selected candidates. `repairExecutions` counts tasks that ran a second candidate. `repairAdoptions` counts those that selected it. Check `round`, `reason`, `criteria` and `trial` in `selection.candidates` for the verdict and delivery digest in each round. Only valid pairs with a new revision contribute to `newRevisionMeanDelta`. The runner keeps the original trial while it waits for a conversation reply. It reports the wait in `waitMs` and unknown model duration as `null`.

## Result limits

The executor processes public materials in an isolated workspace. The improver uses `evidence/trial-index.json` to locate original inputs, complete deliverables and the execution trace. It can read commands and their output as needed. For the current conversation, use `evidenceDirectory` from `review` to locate the directory. Each quote must match the trial’s file content, extracted cells, commands or tool output exactly. A command line alone cannot support a pass. For a pass based on command output, the Agent must confirm exit code zero.

The reviewer checks the target defect and prior behavior separately. A candidate must fix the confirmed defect and retain verified baseline behavior. For named JSON and YAML outputs, the runner checks that tables of two or more records keep their common fields. This check accepts new fields and changes to row order and values. For JSON reports that both Code runs create, the runner also checks named fields at the top level and one level below it. The proposer receives the frozen acceptance checks and instructions to retain existing field names.

From the first candidate review, use `evidence/prior-index.json` to read baseline deliverables. Match records by business identifiers and check values against the task’s rounding rules and tolerances. When the baseline contains readable text, a finding of preservation or regression must quote the baseline (`beforeQuote`) and candidate (`quote`) from files with the same name. For each spreadsheet cell, quote the complete `address=value` line. If a list retains only the first few identifiers, use both entries to check which identifiers were lost. Record pre-existing defects in `gap`. A regression requires evidence of a new loss. A change in row number alone cannot show reduced precision. An unconfirmed requirement blocks selection.

Searchable text includes spreadsheet cells, document body text, slides and speaker notes. The reviewer can still read the original files. Text alone cannot verify the visual layout.

The reviewer can check missing evidence once more. The engine also requests a second check when a passing baseline quality finding has an open question or the review identifies a loss of prior behavior. Only a defect with supporting evidence can trigger a general proposal. The runner reports `INSUFFICIENT_EVIDENCE` for remaining gaps and `REVIEW_UNAVAILABLE` for invalid reviews. Without a user correction, only general proposals are available. If no revision qualifies, the runner retains the baseline. After selection and sealing, an offline process runs the upstream Office and Code rules. Reports with `mode: rule` show the raw rule scores. Office excludes optional model grades. Code tasks that use pytest receive the test pass rate. The `llm: false` setting applies to final scoring.

After a local judge fix, use `corepack pnpm benchmark:workbuddy -- rescore --plan "$PLAN"` to score only sealed files under a new fingerprint. The runner records the current Python package fingerprint in `graderRevision` and retains the original execution environment in the plan. Other runtime changes block rescoring. Tasks that fail evidence checks remain unscored. The command returns a nonzero exit status for these failures. Read the report with the new fingerprint.

Docker trials share an Office image. Tasks that need extra MCP infrastructure remain in the count as unscored. Office and Web snapshots allow up to 2,048 regular files and 16 MiB of data. Code allows up to 8,192 regular files and 64 MiB. Code can retain relative links from the original archive to existing files or directories inside the repository. New or changed links and excess data cause execution failure. See the [experiment decision](../decisions/proposed/process/2026-12-12-workbuddy-benchmark.en.md) for container and service validation requirements.

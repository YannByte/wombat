# WorkBuddy-Bench local development checks

English | [中文](README.zh-CN.md)

Use three Office development tasks to check Harness² delivery quality. The public CLI returns the initial trial and the selected delivery. WorkBuddy grades both outputs with the same rules and LLM judge. The result measures this delivery only. See the [benchmark decision](../../docs/decisions/proposed/process/2026-12-17-workbuddy-benchmark.en.md) for formal acceptance.

The improver uses the built-in Harness² `office` domain and the public `metadata.category` from each task’s `task.toml`. All three tasks share one improvement goal. Only WorkBuddy reads the grading criteria after delivery.

## Prepare the environment

Use macOS, Python 3.12, the system `sandbox-exec` and the Codex CLI. Install pytest 8.3.4 and PyYAML 6.0.2 for scoring. Activate the scoring environment. Use the managed Wombat installation, or run `corepack pnpm build` and set `WOMBAT_BENCH_CLI` to the absolute path of `dist/wombat.js`. Install a trusted Poppler distribution. Set `WOMBAT_BENCH_PDFTOTEXT` to the absolute path of its `pdftotext` executable if it is outside PATH. DSH and Codex sessions bind the paths and executable hashes of Python 3 and `pdftotext`.

Put the original Office v1.0 archive at `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz` or pass `--archive` on each call. The tool checks the pinned SHA-256. Store inputs, traces, deliverables and scores in a private directory outside the repository. Keep credentials out of task directories and run data out of Git.

Sign in to the DeepSeek Harness desktop app on macOS. DSH uses `deepseek-account/deepseek-flash` by default. Setting `WOMBAT_DSH_MODEL_GATEWAY` selects `deepseek-official/deepseek-flash`. Keep the route fixed throughout a run. Follow the [CLI setup](../../docs/guides/cli.en.md) and check `wombat models --agent dsh`. DSH runs `python3` and `pdftotext` through native Bash in a sandbox without network access. If the same directory contains `pdfinfo`, the script also configures it for DSH.

For a separate Codex control, add `--executor codex` at every stage and use a new run directory. This selects GPT-6.1 Terra at medium effort with Fast. Both configurations use separate Codex sessions for improvement and internal review with GPT-6.3 Astra at high effort with Fast. Check sign-in with `wombat agents --json`. The runner prefers the native Codex executable in the ChatGPT desktop app, which supports file-based ChatGPT sign-in. Other native Codex executables require `CODEX_API_KEY` or `OPENAI_API_KEY`. Do not use login wrappers or link personal login files yourself.

## Configure the external judge

Use Git and uv to prepare the pinned WorkBuddy-Bench revision outside the repository. If you already have that checkout and its virtual environment, just set `WOMBAT_WORKBUDDY_HOME`. The runner checks the framework source and uses its `.venv/bin/python` to run the original Office judge.

```sh
export WOMBAT_WORKBUDDY_HOME="$HOME/.cache/wombat/workbuddy/workbuddy-bench"
git clone https://github.com/Tencent/workbuddy-bench.git "$WOMBAT_WORKBUDDY_HOME"
git -C "$WOMBAT_WORKBUDDY_HOME" checkout --detach a4ef69ca0615a40b442c8f162361ab504b51bc4f
uv sync --project "$WOMBAT_WORKBUDDY_HOME" --frozen
```

The default judge is local Codex with GPT-6.3 Astra at high effort and Fast. Set `WOMBAT_BENCH_JUDGE_MODEL` to change only the judge model. Each rubric gets a temporary read-only session. WorkBuddy builds the prompt from the task instructions, rule score, artifact evidence and that rubric. The judge does not inherit execution or improvement conversations. Both sides together require 62 judgments. Retries and format repairs can add calls.

To use a trusted Chat Completions gateway, set `WOMBAT_BENCH_JUDGE=gateway` and configure `WORKBUDDY_VERIFIER_LLM_BASE_URL`, `WORKBUDDY_VERIFIER_LLM_MODEL` and `WORKBUDDY_VERIFIER_LLM_API_KEY`. The gateway receives the same grading materials. The first `compare` fixes the judge configuration. Run records exclude the key.

## Run and resume

```sh
RUN=$(mktemp -d "$HOME/wombat-p0.XXXXXXXX")
export WOMBAT_DATA_HOME="$RUN/data"
corepack pnpm bench:workbuddy --run "$RUN" --stage improve
```

The default experiment includes all three tasks. Use `--task TASK` to run tasks separately within this group. Grading waits for the entire group. To evaluate furniture refinishing alone, add `--only-task furniture-refinish-L3-016 --trial-timeout-ms 300000` to the first `improve` command in a new directory. This creates a single-task experiment with 300 seconds per trial.

`--trial-timeout-ms` defaults to 180000 and accepts 1000 to 300000 milliseconds. The same limit applies to the baseline, proposals and composition. The first command saves the task scope and limit in `$RUN/experiment.json`. Later commands reuse these settings. Start a new experiment to change either setting. Repeating a command under the same conditions reuses completed steps.

Each isolated proposer or composer has up to 300 seconds within the remaining exploration budget. After a pause with `ROLE_TIMEOUT`, repeat `--stage improve --task TASK` to resume the same segment. Completed calls remain recorded.

A terminal `NO_DELIVERY` returns a nonzero exit code. To start a separate attempt for that task, use `--stage improve --task TASK --retry`. The original stays in place. You cannot retry a selected delivery to seek a higher score.

```sh
corepack pnpm bench:workbuddy --run "$RUN" --stage compare
corepack pnpm bench:workbuddy --run "$RUN" --stage report
```

Once all explorations in the experiment have stopped, `compare` queries the live baseline, selection and chosen trial. It verifies model settings, Harness loading and file hashes. It keeps the original draft separate from the submitted weekly report and passes the sealed actions and final reply to the Office evaluator. At K = 1, use the sole composition. A paused task blocks grading for the entire group. A terminal failure or a hash mismatch leaves that pair unscored. Other valid pairs can still be graded.

## Read the scores

Office calculates the fraction of rubrics that pass and uses the weights in each task's `judge.yaml` to combine the scores. It rounds the model score and then the combined score to four decimal places. Furniture refinishing and the inspection notice use 70% rules and 30% model. The weekly report uses 80% and 20%. The original judge counts individual request or format errors as failed rubrics. Check `rubricErrors` for their count. If an entire side fails to grade, the pair has no score. Fix the cause and repeat `compare` to reuse completed rule checks and fully graded sides.

Read `meanBaseline`, `meanSelected` and `meanDeltaPoints` in `$RUN/report.json`. Each task's `components` lists scores and weights for both sides. See `llm.rubrics` in `$RUN/<task>/scores/<baseline|selected>/submission.json` for verdicts and reasons. The offline `report` step checks XML, rule scores, evidence hashes and verdicts. It recalculates combined scores and differences. Missing tasks prevent aggregation.

Check `firstPassDelivered` and `missingReasons` before reading averages. Each entry in `attemptHistory` gives the attempt directory, retry source, session usage, recorded executions, role calls and grading costs, including failed requests. Use the attempt directory for retried submissions. Parallel call times overlap. Unknown token counts are `null`. Judge failures retain error categories without raw transport messages.

Start a new run directory after changes to the CLI, benchmark or judge configuration. Run `python3 -B -m unittest discover -s benchmarks/workbuddy` to test the tool. The original scoring integration test requires the Office archive at the default path and `WOMBAT_WORKBUDDY_HOME`. It uses only a local mock gateway.

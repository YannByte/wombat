# WorkBuddy-Bench local development checks

English | [中文](README.zh-CN.md)

Use three Office development tasks to check Harness² delivery quality. The public CLI returns the initial trial and the selected delivery. Apply the same WorkBuddy rules to both outputs. The result measures this delivery only. See the [benchmark decision](../../docs/decisions/proposed/process/2026-12-17-workbuddy-benchmark.en.md) for formal acceptance.

## Prepare the environment

Use macOS, Python 3.12, the system `sandbox-exec` and the Codex CLI. Install pytest 8.3.4 and PyYAML 6.0.2 for scoring. Activate the scoring environment. Use the managed Wombat installation, or run `corepack pnpm build` and set `WOMBAT_BENCH_CLI` to the absolute path of `dist/wombat.js`. Install a trusted Poppler distribution. Set `WOMBAT_BENCH_PDFTOTEXT` to the absolute path of its `pdftotext` executable if it is outside PATH. DSH and Codex sessions bind the paths and executable hashes of Python 3 and `pdftotext`.

Put the original Office v1.0 archive at `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz` or pass `--archive` on each call. The tool checks the pinned SHA-256. Store inputs, traces, deliverables and scores in a private directory outside the repository. Keep credentials out of task directories and run data out of Git.

By default, DSH runs tasks with `deepseek-official/deepseek-flash`. Follow the [CLI setup](../../docs/guides/cli.en.md) and check `wombat models --agent dsh`. DSH runs `python3` and `pdftotext` through native Bash in a sandbox without network access. If the same directory contains `pdfinfo`, the script also configures it for DSH.

For a separate Codex control, add `--executor codex` at every stage and use a new run directory. This selects GPT-6.1 Terra at medium effort with Fast. Both configurations use separate Codex sessions for improvement and internal review with GPT-6.3 Astra at high effort with Fast. Use the native macOS Codex executable on PATH. Provision an independent credential for the authorized model service through `CODEX_API_KEY` or `OPENAI_API_KEY` in the runner environment. The runner rejects login wrappers and missing credentials. Never link a personal login file into a session. Check model availability separately.

## Run and resume

```sh
RUN=$(mktemp -d "$HOME/wombat-p0.XXXXXXXX")
export WOMBAT_DATA_HOME="$RUN/data"
corepack pnpm bench:workbuddy --run "$RUN" --stage improve
```

The command starts the selected trials directly. Select one task with `--task`. Repeating a command under the same conditions reuses completed steps. Start a new experiment if conditions change or a trial terminates. Keep the original records.

```sh
corepack pnpm bench:workbuddy --run "$RUN" --stage compare
corepack pnpm bench:workbuddy --run "$RUN" --stage report
```

After all three selections, `compare` queries the live baseline, selection and chosen trial. It verifies model settings, Harness loading and file hashes. It keeps the original draft separate from the submitted weekly report and passes the sealed actions and final reply to the Office evaluator. At K = 1, use the sole composition. A missing delivery or a hash mismatch stops scoring. Scoring never runs a model.

Read `meanBaseline`, `meanSelected` and `meanDeltaPoints` in `$RUN/report.json`. Missing tasks prevent aggregation. The runner checks the XML results against both score records and verifies each reported difference. Use a fresh run directory after CLI or benchmark changes. Run `python3 -B -m unittest discover -s benchmarks/workbuddy` to test the tool.

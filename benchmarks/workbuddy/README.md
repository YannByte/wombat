# WorkBuddy-Bench local development checks

English | [中文](README.zh-CN.md)

Use three Office development tasks to check Harness² delivery quality. The public CLI returns the initial trial and the selected delivery. Apply the same WorkBuddy rules to both outputs. The result measures this delivery only. See the [benchmark decision](../../docs/decisions/proposed/process/2026-12-17-workbuddy-benchmark.en.md) for formal acceptance.

## Prepare the environment

Use macOS, Python 3.12, the system `sandbox-exec` and the Codex CLI. Install pytest 8.3.4 and PyYAML 6.0.2 for scoring. Run `corepack pnpm build`. Put the virtual environment’s `bin` and a `wombat` launcher for `node /absolute/path/dist/wombat.js "$@"` first on PATH.

Put the original Office v1.0 archive at `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz` or pass `--archive` on each call. The tool checks the pinned SHA-256. Store inputs, traces, deliverables and scores in a private directory outside the repository. Keep credentials out of task directories and run data out of Git.

Execution uses GPT-6.1 Terra at medium effort. Improvement and internal review use GPT-6.3 Astra at high effort. All roles use Fast. Check that isolated Codex processes can access an authorized model service. A login in your terminal does not establish access in a temporary home. The tool does not read login files or grant approvals.

## Run and resume

```sh
RUN=$(mktemp -d "$HOME/wombat-p0.XXXXXXXX")
export WOMBAT_DATA_HOME="$RUN/data"
corepack pnpm bench:workbuddy --run "$RUN" --stage improve
```

When a request waits for approval, use its ID in `wombat system approve ID` in a terminal. Review the scope. After approval, repeat the original command. Saving a Case, executing a baseline and starting improvement require separate approvals. Select one task with `--task`. Repeating a command under the same conditions reuses completed steps. Start a new experiment if conditions change or a trial terminates. Keep the original records.

```sh
corepack pnpm bench:workbuddy --run "$RUN" --stage compare
corepack pnpm bench:workbuddy --run "$RUN" --stage report
```

After all three selections, `compare` checks trial identities, models and file hashes. It restores the original inputs and each delivered file for scoring. At K = 1, use the sole composition. A missing delivery or a hash mismatch stops scoring. Scoring never runs a model.

Read `meanBaseline`, `meanSelected` and `meanDeltaPoints` in `$RUN/report.json`. Missing tasks prevent aggregation. File-only grading can miss checks that require a trajectory, final reply or original draft snapshot. Run `python3 -B -m unittest discover -s benchmarks/workbuddy` to test the tool.

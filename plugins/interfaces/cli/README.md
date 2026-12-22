# CLI entry

English | [中文](README.zh-CN.md)

Use `compare`, `task`, `case`, `suite`, `lesson` and `report` in the workspace. Commands print summaries by default. Lists support `--jsonl`. Trials run by default. Use `--dry-run` to preview and `resume` after an interruption. The caller manages authorization. Write and reverse changes explicitly with `apply` and `undo`. See the [CLI guide](../../../docs/guides/cli.en.md) and [module instructions](../../AGENTS.md).

Use `wombat diagnose` for a local inspection. Add `--agent` to select an Agent. With `--json`, read the request status, summary and the inspection result in `data`.

Use `--help` on each command to discover its flags. Scripts can request `--json` on stdout. A response is limited to 2 MiB. A named file supplies only its specified input.

A successful call exits 0. An invalid call or failed operation exits 1. Cancellation exits 130. Review change state after an interrupted write before retrying.

`system doctor` checks the CLI installation, PATH and runtime. A warning exits 2. `system update` updates the managed CLI installation.

# CLI entry

English | [中文](README.zh-CN.md)

The CLI exposes structured Harness calls, schema discovery and installation operations. See the [CLI guide](../../docs/guides/cli.en.md) and [module instructions](AGENTS.md).

Use `wombat check` for a local inspection. Add `--agent` to select an Agent. With `--json`, read the request status, summary and the inspection result in `data`. The Wombat Skill uses the current Agent conversation.

The only product method is `harness`. `system api` discovers the contract. `system call` accepts one JSON object up to 1 MiB on stdin. The read deadline is ten seconds and the output limit is 2 MiB. JSON results go to stdout.

A successful call exits 0. An invalid call or failed operation exits 1. Cancellation exits 130. Review change state after an interrupted write before retrying.

`system doctor` checks the local runtime, plugin discovery and bundle compatibility. `system update` updates the managed runtime.

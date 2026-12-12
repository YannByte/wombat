# CLI behavior

[中文](cli.md) | English

The only product method is `harness`. `system api` discovers the contract. `system call` accepts one JSON object up to 1 MiB on stdin. The read deadline is ten seconds and the output limit is 2 MiB. JSON results go to stdout.

A successful call exits 0. An invalid call or failed operation exits 1. Cancellation exits 130. Review change state after an interrupted write before retrying.

`system doctor` checks the local runtime, plugin discovery and bundle compatibility. `system update` updates the managed runtime. See the [CLI guide](../guides/cli.en.md) for invocation.

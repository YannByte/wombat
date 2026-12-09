# Wombat CLI

[中文](cli.md) | English

## Compare a Harness change

Run `wombat system api harness --output-schema --json` to inspect the generated contract. Send one JSON object with `method: "harness"` and `params` to `wombat system call --json` on stdin. Use `plan` to select the workspace, task files and checks. Review the plan before `run`. Use `status` to read an existing trial. Apply an approved candidate with `apply`, check actual loading with `verify`, and reverse an approved write with `undo`.

The [plugin guide](plugin.en.md) explains scope and review. The [CLI reference](../reference/cli.en.md) defines resource limits and exit status.

## Installation and updates

Use `wombat --version`, `wombat system doctor --project PATH --json`, and `wombat system update --check` to check the installation. See the [installation guide](installation.en.md) for updates and recovery.

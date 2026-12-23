# Install and update Wombat

[中文](installation.md) | English

Wombat `v1.0.0-alpha.9` is available only for macOS arm64/x64. The installer selects the archive for your Mac. Installation includes everything needed to run Wombat. No development tools or API key are required.

## Install the CLI

To install the Alpha preview, use the [quick start command](../../README.md#quick-start). Keep the version number in the command. Without it, the installer looks for a stable release.

Open a new terminal and run `wombat --version` to verify the version. If the command is missing, check that PATH includes the `bin` directory under your installation prefix. Run `wombat diagnose` in your project directory. Static checks require no Agent installation or model calls.

Run `wombat system doctor --json` to check the installation. This command checks only the CLI installation, PATH and runtime. Exit code 0 means success, 2 means a warning and 1 means failure. Follow the repair instructions and repeat the check.

## Use Native in Codex (preview)

Use a Codex CLI that supports local plugin marketplaces. Run the [quick start](../../README.md#quick-start) command with `--codex`. The installer verifies the plugin archive for your Mac, registers a local marketplace at `~/.local/share/wombat/codex` by default and installs the plugin through Codex. It includes one Skill, five guides, `wombat-native` and its runtime. You can use it without the user CLI. Installation leaves PATH unchanged.

To update, rerun the command with `--codex` and the same installation prefix. If `wombat-local` points to a source build or another directory, review it with `codex plugin list -m wombat-local --json`. Only if you decide to switch, run `codex plugin remove wombat@wombat-local` and `codex plugin marketplace remove wombat-local` before installing the release.

Start a new session in your project. Select `$wombat:wombat` and enter “Check the test instructions in this project. Use static diagnosis only.” Check the findings, evidence and gaps. If the entry is missing, check whether the Plugin is enabled. If the program is missing, cannot run or has an incompatible protocol, stop the affected steps and check the installation source and platform. You can still discuss visible information. To uninstall the Plugin, run `codex plugin remove wombat@wombat-local`. Keep the local marketplace directory for future use.

To improve project instructions, ask in the original conversation, “Draft a rule to prevent missed tests. Preview the comparison of both versions without running trials.” The current Agent can draft directly. An authorized host subagent can investigate or review the draft and seek counterevidence. Isolated trials use the Codex CLI separately and may incur model charges. Check the model, both revisions, tasks, files and remaining trial count before authorizing execution and material transfer. Review permission alone starts no trial.

If the preflight reports a missing Codex CLI, login or isolation tool, keep the draft. Restore the prerequisite and preview again. After an interruption, check the saved run first. When cancelling, confirm that the independent session stopped. Find the report later by project and goal. Reading it never reruns trials. Authorize apply and undo separately.

## Install from local source

On macOS, use the Node version in [github-release.ts](../../scripts/github-release.ts). From the repository root, run `corepack pnpm install --frozen-lockfile` and then `corepack pnpm install:local`. The command uses the version in the root `package.json`. It builds and verifies both archives in `dist/github`, then installs the Codex plugin and the CLI. It defaults to `~/.local`, leaves PATH unchanged and does not publish.

To install one entry, append `-- --target cli` or `-- --target codex`. Use `--prefix` with an absolute path to change the destination. For an isolated plugin test, also set `CODEX_HOME` to a temporary directory. If the Node license is missing, the command can reuse the notice from a managed CLI with the same Node binary. Otherwise append `-- --runtime-license <file>` with the matching Node distribution license.

Check `wombat system doctor --json` and `codex plugin list -m wombat-local --json`. If one installation fails, fix the error and retry that entry.

## Update

CLI updates preserve your existing Agent configuration and plugins. Remove `--plugin` and `--plugin-only` from older installer commands.

Replace `VERSION` with the target preview version. Check for the update first.

```sh
wombat system update --check --version VERSION
```

After you confirm the version, install the update.

```sh
wombat system update --version VERSION
```

## Install a specific version

Use `--version VERSION` to select a pre-release. Pre-releases do not replace the latest stable release. To use a different installation directory, add `--prefix PATH`.

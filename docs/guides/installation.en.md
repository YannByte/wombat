# Install and update Wombat

[中文](installation.md) | English

Wombat `v1.0.0-alpha.7` is available only for macOS arm64/x64. The installer selects the archive for your Mac. Installation includes everything needed to run Wombat. No development tools or API key are required.

## Install the CLI

To install the Alpha preview, use the [quick start command](../../README.md#quick-start). Keep the version number in the command. Without it, the installer looks for a stable release.

Open a new terminal and run `wombat --version` to verify the version. If the command is missing, check that PATH includes the `bin` directory under your installation prefix. Run `wombat diagnose` in your project directory. Static checks require no Agent installation or model calls.

Run `wombat system doctor --json` to check the installation. This command checks only the CLI installation, PATH and runtime. Exit code 0 means success, 2 means a warning and 1 means failure. Follow the repair instructions and repeat the check.

## Use Native in Codex (local preview)

The local Plugin was tested on macOS arm64 with Codex CLI 0.179.0. It includes one Skill, five guides, `wombat-native` and its runtime. You can use it without the user CLI. Build this preview from source. It is not on a public marketplace. Check the origin of any existing Skill or Plugin with the same name before installation to avoid duplicates.

Install the development dependencies first. Run these commands from the repository root. Replace `NODE_LICENSE` with the path to the LICENSE file for the current Node.js distribution. The output directory must not exist.

```sh
corepack pnpm build
corepack pnpm native:codex -- --runtime-license NODE_LICENSE
codex plugin marketplace add "$PWD/dist/codex-local"
codex plugin add wombat@wombat-local
```

Start a new session in your project. Select `$wombat:wombat` and enter “Check the test instructions in this project. Use static diagnosis only.” Check the findings, evidence and gaps. If the entry is missing, check whether the Plugin is enabled. If the program is missing, cannot run or has an incompatible protocol, stop the affected steps and check the installation source and platform. You can still discuss visible information. To uninstall the Plugin, run `codex plugin remove wombat@wombat-local`. Keep the local marketplace directory for future use.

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

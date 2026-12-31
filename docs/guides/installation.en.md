# Install and update Wombat

[中文](installation.md) | English

Wombat `v1.0.0-alpha.12` is available only for macOS arm64/x64. The installer selects the archive for your Mac. Installation includes everything needed to run Wombat. No development tools or API key are required.

## Install the CLI

To install the Alpha preview, use the [quick start command](../../README.md#quick-start). Keep the version number in the command. Without it, the installer looks for a stable release.

Open a new terminal and run `wombat --version` to verify the version. If the command is missing, check that PATH includes the `bin` directory under your installation prefix. Run `wombat improve --help` in your project directory to inspect the available options.

Run `wombat system doctor --json` to check the installation. This command checks only the CLI installation, PATH and runtime. Exit code 0 means success, 2 means a warning and 1 means failure. Follow the repair instructions and repeat the check.

## Optional Skill

### Install in Codex

The development checkout includes an optional Codex plugin. First install the CLI from the same checkout as described below. The plugin supplies instructions only. It does not include the CLI, a model or credentials. Run these commands at the root of the Wombat repository.

```sh
codex plugin marketplace add .
codex plugin add wombat@wombat-tools
```

Start a new Codex conversation in the target project. Type `$` and select `wombat:wombat`. For example, ask “$wombat:wombat Prepare a comparison task from my correction. Preview it without running trials.” If the entry is missing, check `codex plugin list` and restart the session. To remove the plugin, run `codex plugin remove wombat@wombat-tools`. This leaves the CLI and project files in place.

### Copy manually

Agents with shell access can run `wombat` directly. To enable guidance, copy [SKILL.md](../../plugins/interfaces/cli/skill/wombat/SKILL.md) from the matching revision or `skills/wombat` in the installed version into a host Skill directory such as `.agents/skills/wombat/SKILL.md`. Preserve existing files. Remove only your copy to disable it. Installation does not register a marketplace.

Check `wombat --version` and the relevant command’s `--help`. If a command is unavailable, keep the draft and install a compatible CLI before continuing. Missing delegation or isolation leaves that step pending.

## Install from local source

On macOS, use the Node version in [github-release.ts](../../scripts/github-release.ts). From the repository root run `corepack pnpm install --frozen-lockfile` followed by `corepack pnpm install:local`. This builds and verifies one local CLI archive in `dist/github` and installs it under `~/.local` without changing PATH or publishing.

Append `-- --prefix <path>` for an absolute installation path. If no matching Node license is available, use `-- --runtime-license <file>`. Verify with `wombat system doctor --json`.

## Update

Updating the CLI preserves your Agent configuration and any Skill you copied.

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

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Check and Improve Your Agent Harness

English | [中文](README.zh-CN.md)

Wombat is a local plugin for improving agent harnesses. Start in the current workspace when a project instruction points to a missing file or your agent keeps skipping an installation check. Wombat finds problems in instructions, Skills, Hooks, and workflow references. It also compares the results of a task before and after an instruction change.

## Install

**Stable: [`v0.9.0`](https://github.com/YannByte/wombat/releases/tag/v0.9.0).**

Check the installation guide for the supported agent and local CLI requirements. The commands below install the stable version. Workspace checks and rechecks are available on `main` and are pending a stable release.

macOS or Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

Open a new agent conversation in the target workspace and invoke `$wombat:wombat`. If the plugin does not appear, run `wombat system doctor --json` to check installation and discovery. [Installation guide](docs/guides/installation.en.md)

## Use Wombat

### Find a configuration issue

Check a supported agent's configuration in the current workspace. The check is read-only and reports the location, evidence, and a proposed diff when a fix is available.

> $wombat:wombat Check the agent configuration for this workspace. Do any project instructions or Skills point to missing files? Show me the diff for each available fix.

Review and authorize the diff, then ask Wombat to recheck the original finding. Use the application receipt to undo the change. Hook execution and effective permissions require evidence from the host. [Plugin guide](docs/guides/plugin.en.md)

### Test an instruction change on a real task

Choose a task you can reproduce. Describe what to improve and which steps to preserve. Wombat compares the current instructions and proposed changes under matched conditions, and shows the deliverables, check results, and file diff.

> $wombat:wombat Compare the current instructions and proposed changes on the same local release task. Check whether they add installation verification and preserve normal packaging.

Review the results before authorizing a change. Then verify that the instructions load in a fresh session. This workflow requires an Apple silicon Mac, a signed-in, supported local agent, and a root `AGENTS.md` in the workspace. [Trial guide](docs/guides/plugin.en.md#harness-trial)

## Platforms and data

Archives support macOS arm64/x64, Linux glibc arm64/x64, and Windows x64. Configuration checks run locally. During a trial, the agent sends the selected materials to its model service. Reports and undo records stay on the machine. [Privacy](docs/reference/privacy.en.md)

## Update

Rerun the installation command above to update Wombat and its plugin. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for update options and runtime-only updates.

## Help and contribution

Describe what happened and which tools you used. You can omit private logs. [Report a problem](https://github.com/YannByte/wombat/issues) · [Security policy](.github/SECURITY.md) · [Build from source and contribute](.github/CONTRIBUTING.md) · [CLI guide](docs/guides/cli.en.md)

## License

[MIT](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)

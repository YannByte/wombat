<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Improve your Codex harness

English | [中文](README.zh-CN.md)

Wombat is a local Codex plugin. It runs the same task with different workspace instructions and shows the deliverables, check results, and file diff. After review you can apply a candidate, check loading in a fresh session, or undo the change.

## Install Wombat

**Stable: [`v0.9.0`](https://github.com/YannByte/wombat/releases/tag/v0.9.0).**

Install a version of Codex that supports native plugins and provides the local `codex` command. Trials use the existing Codex sign-in.

Install Wombat and its plugin on macOS or Linux.

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Install in Windows PowerShell.

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

## Compare changes on one task

On Apple silicon, open a workspace with a root `AGENTS.md` in a new Codex conversation. Specify the task, the behavior to improve and preserve, and which files the trial can use.

> $wombat:wombat Compare the current instructions and proposed changes on the same local release task. Check whether they add installation verification and preserve normal packaging.

Review the diff and evidence before applying a candidate. See the [plugin guide](docs/guides/plugin.en.md#harness-trial) for trial scope and undo, and the [CLI guide](docs/guides/cli.en.md) for structured access.

## Platforms and privacy

Archives support macOS arm64/x64, Linux glibc arm64/x64, and Windows x64. Workspace trials currently require local Codex sign-in on macOS arm64. Codex sends the selected materials for execution. Trial state and deliverables stay on the machine. See [Privacy](docs/reference/privacy.en.md).

## Update

Rerun the installation command above to update Wombat and its Codex plugin. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for update options and runtime-only updates.

## Help and contribution

When you [report a problem or request](https://github.com/YannByte/wombat/issues), describe what happened and the tools you used. You can omit private logs. Use the [security policy](.github/SECURITY.md) to report security problems. See [Contributing](.github/CONTRIBUTING.md) for source development.

## License

[MIT](LICENSE). See [third-party notices](licenses/THIRD_PARTY_NOTICES.md) for dependency licenses.

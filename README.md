<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Help your agent work better in your project

English | [中文](README.zh-CN.md)

Wombat is an open-source tool for improving your **Agent Harness**. The harness includes the instructions, Skills, tools, and verification steps your agent uses to work in a project.

**Start with Check.** Find broken references, missing verification commands, and configuration problems in your workspace. Each finding shows its source and evidence. When a fix is available, review the diff, apply it, recheck the original finding, or undo the change.

[Run your first check](#quick-start) · [See an example](#check-example)

## Quick start

**Stable: [`v0.11.0`](https://github.com/YannByte/wombat/releases/tag/v0.11.0).**

The plugin requires a supported local agent. See the [installation guide](docs/guides/installation.en.md) for compatibility.

macOS or Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

Open a new agent conversation at the repository root and send this request.

> $wombat:wombat Check this workspace for broken references in project instructions and Skills, and for missing verification commands. Show me the evidence and any proposed fixes.

If the plugin does not appear, run `wombat system doctor --json`. For structured requests, see the [CLI guide](docs/guides/cli.en.md).

## Check example

A project's release instructions reference `verify:installation`. The package declares `verify:install`. Check locates the broken reference at `AGENTS.md:3` and proposes this change.

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

After you approve and apply the diff, recheck the same finding to confirm the script reference resolves. The application receipt lets you undo the change. If the reviewed files change before application, Wombat reports a conflict.

## What Check covers

| Area | What it checks |
|---|---|
| Project instructions and Skills | Discovers applicable instructions and Skill manifests. Resolves local references from the file that contains them. |
| Workflow commands | Checks literal script paths, npm and pnpm script references, and Make targets that can be resolved statically. |
| Agent configuration | Checks supported configuration and Hook declarations. Actual loading, activation, and effective permissions require their own evidence. |
| DSH bundles | Discovers the declared patch entry point and checks its path and YAML structure. |

The CLI returns a short JSON summary with coverage counts and an exclusion preview. The complete report stays on your machine. An agent can retrieve evidence by file, rule, or finding as needed.

In a check of the [DeepSeek SuperAgent prototype](https://github.com/deepseek-ai/dsh-superagent-prototype), Wombat found the DSH bundle patch, two source Skills, fifteen prompt files, and the `scripts.check` entry from the repository root. Deleting the patch in a disposable copy produced a finding at the manifest declaration.

## Roadmap

| Step | Status | Goal |
|---|---|---|
| **Check** | Implemented | Find configuration and reference problems, then verify the repair. |
| **Learn** | Planned | Turn successful workflows and human corrections into reusable Skills. |
| **Improve** | Planned | Compare changes on the same task and use the results to guide the next revision. |

The longer-term goal is **Harness RSI** (recursive self-improvement). Each task can reveal a better way to work. Wombat aims to capture that lesson, verify that the change helps, and carry the evidence into the next task. An existing limited trial workflow is described in the [advanced guide](docs/guides/plugin.en.md#harness-trial).

## Platforms and data

Archives support macOS arm64/x64, Linux glibc arm64/x64, and Windows x64. Check reads project files locally. Reports and undo records stay on your machine. [Privacy](docs/reference/privacy.en.md)

## Update

Rerun the installation command above to update Wombat and its plugin. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for update options and runtime-only updates.

## Help and contribution

[Report a problem](https://github.com/YannByte/wombat/issues) · [Security policy](.github/SECURITY.md) · [Build from source and contribute](.github/CONTRIBUTING.md)

## License

[MIT](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)

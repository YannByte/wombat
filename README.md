<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Continuously Improve Your Agent Harness

English | [中文](README.zh-CN.md)

Wombat is an open-source local plugin for checking and improving an agent harness. Suppose your agent packages every release but needs a reminder to test the installation. Wombat can check whether the verification script referenced by your release instructions still exists. It can also rerun the same task to see whether revised instructions get the agent to perform that check.

## What is a harness?

The same model can have different context, tools, rules, and completion criteria in different projects. The **agent harness** is the working environment and set of mechanisms that govern how the model performs a task.

| Component | Example in a release task |
|---|---|
| Project instructions | Require an installation check before release |
| Context and memory | Supply project conventions and the cause of the last installation failure |
| Skills | Define a reusable workflow for packaging, installation, and verification |
| Tools and MCP | Provide build commands and dependency lookups |
| Hooks and permissions | Determine when checks run and which actions need approval |
| Evaluation and feedback | Use installation results and startup tests to assess the deliverable |

## How do you verify an improvement?

First, reproduce the missed check with the current instructions. Then try the proposed instructions with the same project materials. Compare the deliverables and execution records. Did the agent run the installation check? Did packaging still succeed? If the original run already passed, the trial cannot establish that the change fixed the problem.

## Harness RSI

Wombat's long-term goal is recursive self-improvement (RSI) of the harness. Task results and human corrections can guide changes. After verification and review, those changes shape the next run. Its outcome helps the agent decide which lessons to keep and which rules to revise.

```mermaid
flowchart TD
    A["Run a task · 执行任务"] --> B["Review evidence · 分析结果"]
    B --> C["Propose a change · 提出改动"]
    C --> D{"Trial shows improvement? · 对照试跑有改善吗？"}
    D -->|Yes · 有| E["Apply after approval · 审阅并批准后应用"]
    D -->|No or unclear · 无或待确认| B
    E -->|Next task · 后续任务| A
```

The design has three independent capabilities. Each addresses a different question about the same release task.

| Capability | Question | Availability |
|---|---|---|
| **Check** · Inspect configuration | Does the verification script referenced by the release instructions exist? Does the repair pass a recheck? | Checks and rechecks are available in the stable release |
| **Learn** · Reuse experience | Can the successful steps and human corrections become a Skill for the next release? | Planned for Skill creation and updates |
| **Improve** · Compare outcomes | Does the agent now verify installation without a reminder and still complete packaging? | Project instruction trials are available in the stable release |

## Install

**Stable: [`v0.10.0`](https://github.com/YannByte/wombat/releases/tag/v0.10.0).**

Check the installation guide for the supported agent and local CLI requirements. The commands below install the stable version.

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

### Check · Inspect the workspace

Check a supported agent's configuration in the current workspace. The check is read-only and reports the location, evidence, and a proposed diff when a fix is available.

> $wombat:wombat Check whether the installation scripts referenced by the project instructions and release Skill exist. Show me proposed fixes for broken references.

Review and authorize the diff, then ask Wombat to recheck the original finding. Use the application receipt to undo the change. Hook execution and effective permissions require evidence from the host. [Plugin guide](docs/guides/plugin.en.md)

### Improve · Test an instruction change on a real task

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

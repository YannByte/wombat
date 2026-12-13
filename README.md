<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Use what you learn from one task to improve the next

English | [中文](README.zh-CN.md)

**Alpha: [`v1.0.0-alpha.1`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.1).**

**Wombat** helps you improve your workspace's **Agent Harness**, the instructions, Skills, Hooks, scripts, and settings your AI agent relies on. Check the setup for problems, review candidate revisions, and undo applied changes by receipt.

[Quick start](#quick-start) · [See it in action](#see-it-in-action) · [How it works](#how-it-works)

## Quick start

Install Wombat and its plugin with one command. Plugin installation requires a compatible local Codex installation; CLI workspace checks cover Codex, Claude Code, and DeepSeek Harness setups.

macOS or Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.1 --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Version 1.0.0-alpha.1 -Plugin
```

Open a new Codex conversation in your workspace and choose the task you want to run.

- **Check workspace configuration:** Run Wombat via the CLI (or ask `$wombat:wombat Check this workspace for broken references in instructions, Skills, Hooks, and scripts.` in a new Codex conversation) to inspect Codex, Claude Code, and DeepSeek Harness configurations with no model calls or hook/script execution.
- **Review and verify a Skill edit.** In a conversation, provide the workspace `SKILL.md` and the desired change, review the diff, and verify discovery and activation before deciding whether to apply it.

If the plugin does not appear, run `wombat system doctor --json`. See the [CLI guide](docs/guides/cli.en.md), [installation guide](docs/guides/installation.en.md), and [plugin guide](docs/guides/plugin.en.md) for commands and setup details.

## See it in action

Ask Codex: `$wombat:wombat Check AGENTS.md for broken script references.` When a rule supports a repair, Wombat shows a diff with its source evidence.

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

Approve the edit to apply it, then recheck the original finding. Wombat reports a conflict if the target or a dependency changed after review. Use the application receipt to undo the edit.

## How it works

- **Static checks.** Inspect workspace instructions, Skills, Hooks, and workflow references for Codex, Claude Code, and DeepSeek Harness.
- **Shared candidates.** Rule repairs and single-file Skill edits share revision review, application, and undo.
- **Local records.** Check evidence, candidates, and receipts stay on the machine. See [Privacy](docs/reference/privacy.en.md).

## Improve the next task

Inspired by **Harness²**, Wombat uses task comparisons for recursive self-improvement (RSI). For example, if a monthly report omits its sources, test a Skill change against the same ledger. Check whether the new report cites the sources and keeps the figures correct.

- **Compare results.** Run both versions in separate Codex sessions with the same model and materials. Check commands and files. Use `wombat agents` and `wombat models --agent codex` to check available options. You can use a different model or the current conversation to propose changes. Claude Code and DSH support static checks and reading selected traces. Only Codex runs isolated trials.
- **Reuse a lesson.** Review the evidence and confirm the lesson separately. Use a new ledger to check whether the change helps next month. You decide which edits to apply.

See the [CLI guide](docs/guides/cli.en.md) for the workflow in this source tree. Save a task as a Case, compare two models with the same Harness, and review the results offline. Automatic generation of reusable Skills remains planned.

## Platforms

Release archives support macOS arm64/x64, Linux glibc arm64/x64, and Windows x64.

## Update

Rerun the installation command above to update Wombat and its plugin. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for update options and runtime-only updates.

## Help, contribution, and license

[Report a problem](https://github.com/YannByte/wombat/issues) · [Security policy](.github/SECURITY.md) · [Build from source and contribute](.github/CONTRIBUTING.md) · [MIT](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)

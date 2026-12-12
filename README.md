<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Use what you learn from one task to improve the next

English | [中文](README.zh-CN.md)

**Stable: [`v0.11.0`](https://github.com/YannByte/wombat/releases/tag/v0.11.0).**

**Wombat** helps you improve your workspace's **Agent Harness**, the instructions, Skills, Hooks, scripts, and settings your AI agent relies on. Check the setup for problems and test whether changes to project instructions help on a task you can reproduce.

[Quick start](#quick-start) · [See it in action](#see-it-in-action) · [How it works](#how-it-works)

## Quick start

Install Wombat and its plugin with one command. Plugin installation requires a compatible local Codex installation; CLI workspace checks cover Codex, Claude Code, and DeepSeek Harness setups.

macOS or Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

Open a new Codex conversation in your workspace and choose the task you want to run.

- **Check workspace configuration:** Run Wombat via the CLI (or ask `$wombat:wombat Check this workspace for broken references in instructions, Skills, Hooks, and scripts.` in a new Codex conversation) to inspect Codex, Claude Code, and DeepSeek Harness configurations with no model calls or hook/script execution.
- **Run a matched `AGENTS.md` trial (macOS arm64 with an existing Codex login):** Open a new Codex conversation and ask `$wombat:wombat Our last task missed a required check. Propose a revision to project-root AGENTS.md, run matched executions against the current instructions.`

If the plugin does not appear, run `wombat system doctor --json`. See the [CLI guide](docs/guides/cli.en.md), [installation guide](docs/guides/installation.en.md), and [plugin guide](docs/guides/plugin.en.md) for commands and setup details.

## See it in action

Suppose your AI agent skipped a required verification step on a task, and you want to update project-root `AGENTS.md` without breaking the expected deliverable. Ask inside Codex:

> $wombat:wombat Propose a revision to project-root AGENTS.md for our delivery task, compare it against the current instructions, confirm the verification command runs and the expected file is still produced.

Illustrative example of a matched trial summary:

```text
Trial · delivery-task (matched runs, project-root AGENTS.md)
---------------------------------------------------------------------------
Check                                     Current         Generated rev-1
---------------------------------------------------------------------------
[Improve] Verification command event      FAIL (omitted)  PASS (exit 0)
[Preserve] Expected output file           PASS            PASS (verified)
---------------------------------------------------------------------------
Result:   Review AGENTS.md diff (target improved, preserved check passed)
Records:  Local report saved · undo record created on apply
```

Review the exact diff and approve it before Wombat writes to the workspace. After applying a trial change, verify loading in a fresh Codex session. If the file changed after review, Wombat reports a conflict. Use the local receipt to undo an applied change.

A static check can identify a broken script reference at `AGENTS.md:3`. When the evidence supports a repair, Wombat can show a minimal diff like this.

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

## How it works

Wombat separates static configuration checks from matched instruction trials, while routing every change through the same review and undo path.

```text
  Task issue or workspace configuration drift
                    |
       +------------+------------+
       v                         v
  Static config check       Matched trial (Codex, macOS arm64)
  no model calls,           current AGENTS.md vs. generated revision
  no hook/script execution  command events and output files
       +------------+------------+
                    v
  [ Review exact diff -> Approve & apply -> Recheck or Undo ]
```

- **Static workspace checks:** Through the CLI, Wombat checks Codex, Claude Code, and DeepSeek Harness configurations without making model calls or executing workspace hooks or scripts.
- **Matched instruction trials:** On macOS arm64 with an existing Codex login, Wombat compares current project-root `AGENTS.md` instructions against revisions it generates, checking command events or resulting files and supporting a loading check in a fresh Codex session after application.
- **Approval, recheck, and undo:** Suggested fixes are reviewed before any file is modified, applied only on approval, rechecked after static edits, and paired with undo records.
- **Data boundaries:** Static checks make no model calls. Trials send selected materials to the Codex model service, while reports and undo records stay local. See [Privacy](docs/reference/privacy.en.md).

## Work in progress

Wombat draws on **Harness²** for recursive self-improvement (RSI) of the Agent Harness. The goal is to use evidence from completed tasks to guide later workspace changes. Planned work includes the following capabilities.

- Evaluating user-supplied edited Skills and model upgrades
- Generating reusable Skills
- Supporting additional execution hosts for trials
- Reusing lessons across tasks

## Platforms

Release archives support macOS arm64/x64, Linux glibc arm64/x64, and Windows x64.

## Update

Rerun the installation command above to update Wombat and its plugin. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for update options and runtime-only updates.

## Help, contribution, and license

[Report a problem](https://github.com/YannByte/wombat/issues) · [Security policy](.github/SECURITY.md) · [Build from source and contribute](.github/CONTRIBUTING.md) · [MIT](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Continuous Improvement for Agent Harnesses

English | [中文](README.zh-CN.md)

**If you shorten `AGENTS.md`, will your agent still run the right tests?**

Wombat is an open-source framework for optimizing your workspace’s Agent Harness. Improve the instructions, Skills, Hooks, scripts, and tool settings your agent uses. Compare both versions on the same real task before you decide which changes to keep.

[Quick start](#quick-start) · [See it in action](#see-it-in-action) · [Optimization strategies](#how-it-works) · [Contribute](.github/CONTRIBUTING.md)

## Quick start

**Alpha: [`v1.0.0-alpha.1`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.1).**

These commands install the CLI and plugin. The plugin requires a compatible local installation of Codex. For the CLI alone, omit `--plugin` or `-Plugin`.

macOS or Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.1 --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Version 1.0.0-alpha.1 -Plugin
```

In your project directory, check the workspace configuration. Static checks run locally without calling a model or executing project Hooks or scripts.

```sh
wombat check
```

For example, if you rename a verification script, Wombat points to the line in `AGENTS.md` that still uses the old name. To see a proposed fix, open a new Codex conversation in the project and ask Wombat to review the references.

> $wombat:wombat Check the script references in AGENTS.md. Show me the proposed diff and the evidence before you edit any files.

When a rule identifies a single fix, you can review a diff like this one.

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

A static recheck can confirm that the script name exists. To see whether the agent actually ran the script, check the task’s execution trace.

If the plugin does not appear, run `wombat system doctor --json`. See the [installation guide](docs/guides/installation.en.md), [plugin guide](docs/guides/plugin.en.md), and [CLI guide](docs/guides/cli.en.md).

## See it in action

Start with a task that often requires a correction. For example, take a patch that causes a test to fail. Include the code and scripts needed to run the test. You can build a larger evaluation suite later.

> $wombat:wombat Trim the repeated testing instructions in AGENTS.md. Have the agent verify this patch under each version of the instructions. Check that the agent still runs the affected module’s tests and reports failures accurately. Show me the trial plan and budget first.

After you approve the plan, Wombat runs the original and candidate versions in separate sessions with the same model and inputs. Compare the commands the agent ran, the test output, and its final response.

```mermaid
flowchart TD
    T["Same task, inputs and model"] --> A["Original Harness"]
    T --> B["Candidate Harness"]
    A --> C["Compare results and execution traces"]
    B --> C
    C --> D{"Goal met and required behavior preserved?"}
    D -->|Yes| E["Review the diff"]
    D -->|No or unclear| F["Keep the original"]
    E -->|Approve| G["Apply and save a receipt"]
    E -->|Decline| F
```

If the agent skips a required test, the shorter version fails your criteria. Wombat reports gaps in the evidence and asks for approval before it writes to your workspace. If a file or dependency changes after review, Wombat reports a conflict. Keep the receipt to undo an applied change.

### Turn one correction into continuous improvement

Save the task, inputs, and acceptance criteria as a **Case**. Run it again the next time you edit your instructions. Add a second patch that should pass the tests. Group the cases into a **Suite** to check whether the agent reports a failure when it should report success.

When the evidence supports a practice, you can confirm it as a **Lesson**. Wombat can use that lesson to propose its next edit. Test it on a patch that played no part in the optimization. This is how Wombat explores recursive self-improvement (RSI).

<a id="how-it-works"></a>

## Optimization strategies

Wombat connects strategies through a common `Improver` interface. Each strategy decides which edits to try. The framework controls the files it can edit, the execution budget, verification evidence, and permission to apply changes.

| Built-in strategy | When to use it | How it verifies a change |
|---|---|---|
| **Rules** | A rule can identify a problem such as a renamed script or a broken reference | Applies a unique fix to an isolated copy and rechecks the original finding |
| **Harness²** | You have a goal and want the agent to explore different edits to instructions or a Skill | Compares task results across candidates and runs a fresh paired comparison for the selected revision |

You can also evaluate a revision you wrote yourself. To develop a strategy, see the `Improver` interface and its built-in implementations. The CLI currently offers these two strategies only.

## Agent support and data

Release packages support macOS arm64/x64, Linux glibc arm64/x64, and Windows x64.

Codex, Claude Code, and DeepSeek Harness (DSH) support static checks and access to traces you select. Only Codex supports isolated trials today. Run `wombat agents` to check the capabilities available on your machine.

Wombat stores execution records, reports, and receipts locally. Trials and model reviews can send selected materials to your model provider. Remove credentials and unrelated files first. See [Privacy](docs/reference/privacy.en.md).

## Update

Rerun the installation command above to update Wombat and its plugin. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for update options and runtime-only updates.

## Contribute

We welcome reproducible tasks, new optimization strategies, and support for more agents. Before you share an example, reproduce the problem with sanitized inputs. Tell us what should improve and what must keep working.

[Report a problem](https://github.com/YannByte/wombat/issues) · [Security policy](.github/SECURITY.md) · [Build from source and contribute](.github/CONTRIBUTING.md) · [MIT](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)

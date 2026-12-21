<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Make Your Agent Work Better

English | [中文](README.zh-CN.md)

**You changed a Skill or workflow. How do you know it helped?**

Wombat is an open-source CLI for improving your Agent Harness. It checks your workspace’s instructions, Skills, Hooks, scripts, and tool settings and suggests changes. Run both versions on the same real task. Compare the agent’s actions and results to decide what to keep.

[Quick start](#quick-start) · [Compare a change](#see-it-in-action) · [CLI guide](docs/guides/cli.en.md) · [Feedback](https://github.com/YannByte/wombat/issues)

## Quick start

**Alpha: [`v1.0.0-alpha.6`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.6).**

Packages are available only for macOS arm64/x64 (Apple Silicon and Intel Macs).

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.6
```

Open a new terminal and run a local static check in your project directory. You do not need an agent. The check does not call a model or run project Hooks or scripts.

```sh
wombat check
```

If you move a test checklist to `references/checklist.md` but forget to update the link in `SKILL.md`, Wombat flags the line that still points to the old location.

Copy the `wombat view` command from the output to inspect the evidence. If the output also includes a `wombat improve --from` command, run it to generate and recheck a proposed fix in an isolated copy.

You can [compare both versions](#see-it-in-action) even if the check finds no issues. A static check can confirm that the linked file exists. To see whether your agent loaded the Skill and ran the tests on the checklist, inspect the execution trace.

If your terminal cannot find `wombat`, check your PATH with the [installation guide](docs/guides/installation.en.md). Run `wombat system doctor --json` to check the installation.

<a id="see-it-in-action"></a>

## Compare a change

Your agent often runs only the default tests and skips tests for the affected module. How can you improve your code verification Skill?

Prepare a patch that causes a test in that module to fail. Include the code and scripts needed to run the tests. Ask an agent with shell access to plan the comparison.

> Use the Wombat CLI to improve my code verification Skill so the agent selects tests based on the changes. Compare both versions on the same patch. Check whether the agent runs the affected module’s tests and reports the failure accurately. Show me the trial plan and budget. Wait for my approval before starting the trials. Leave the project files unchanged.

Review the inputs, model, and budget. Remove credentials and unrelated files. Replace `ID` with the ID from the comparison plan and run `wombat resume ID`. Wombat tests the original and candidate versions in separate sessions with the same model and inputs.

![Compare the original and candidate Harness on the same task. Keep the original unless the change passes verification and you apply the reviewed diff.](assets/harness-comparison-en.png)

| Question | Evidence to inspect |
|---|---|
| Did the agent load the Skill? | Look for evidence of loading in the execution trace. Finding the file in the workspace alone cannot confirm this. |
| Did the agent run the right tests? | Compare the commands and test output from both trials. |
| Did the agent report the failure accurately? | Check each claim in the final response against the test output. |

Keep the original if the candidate still skips tests or the evidence is incomplete. Review the diff. Wombat writes the revision to your project only when you explicitly run `wombat apply`. If a file or dependency changes after review, Wombat reports a conflict. Keep the receipt to revert the change with `wombat undo`.

### Reuse tasks and lessons

Save the task, inputs, and acceptance criteria as a **Case**. Run it again the next time you edit the Skill. Add a second patch that should pass the tests. Group the cases into a **Suite** to check for false reports of failure.

When the evidence supports a practice, you can confirm it as a **Lesson**. Wombat can use that lesson when it proposes the next change. Test the lesson on a new patch to see whether it still applies.

<a id="how-it-works"></a>

## Choose how to improve your Harness

If you already have a revision, use `wombat compare` to preview a comparison with the original. To get a proposal from Wombat, choose a built-in strategy.

| Goal | Strategy and mode | What you get |
|---|---|---|
| Fix a static finding | Rules | If the rule identifies a single fix, Wombat applies it to an isolated copy and rechecks it |
| Review a proposal first | Harness² · Suggest | A revision for review, with no task trials yet |
| Test a change on a saved case | Harness² · Quick | A comparison of one trial per version |
| Try several alternatives | Harness² · Full | Wombat tests alternatives, combines changes, tests the combination independently, and selects a result |

Harness² can revise instructions, Skills, scripts, Hooks, and subagents together. No mode applies the revision automatically. See the [CLI guide](docs/guides/cli.en.md) for commands.

## Agent support and data

Codex, DeepSeek Harness (DSH) and Antigravity support isolated task trials. Claude Code supports static checks and access to traces you select. Run `wombat agents` to check local capabilities before choosing an Agent.

Wombat stores execution records, reports, and receipts locally. Trials and model reviews can send selected materials to your model provider. Remove credentials and unrelated files first. See [Privacy](docs/reference/privacy.en.md).

## Update

Rerun the installation command above to update the Wombat CLI. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for other update options.

## Acknowledgments

We thank the authors and contributors of three open-source projects.

- [Harness²](https://github.com/google-research/harness2) gave Wombat its approach to proposing, testing and combining changes, then selecting a result. We also adapted its role prompts and domain guidance.
- [Pi](https://github.com/earendil-works/pi) inspired Wombat’s small core and the way plugins extend it.
- [Cordis](https://github.com/cordiverse/cordis) handles plugin registration, dependency injection and lifecycle management.

## Contribute

We welcome reproducible tasks, new optimization strategies, and support for more agents. Before you share an example, reproduce the problem with sanitized inputs. Tell us what should improve and what must keep working.

[Report a problem](https://github.com/YannByte/wombat/issues) · [Security policy](.github/SECURITY.md) · [Build from source and contribute](.github/CONTRIBUTING.md) · [MIT](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)

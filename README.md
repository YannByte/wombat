<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Make Your Agent Work Better

English | [中文](README.zh-CN.md)

Wombat is an open-source tool for improving your **Agent Harness** — the instructions, Skills, Hooks, and tool settings that guide your agent in a project.

Start with one Skill or an entire workflow. Ask Wombat to find problems and suggest changes, or bring your own revision. Compare both versions on the same real task, decide what to keep, and reuse what works.

[Quick start](#quick-start) · [Examples](#see-it-in-action) · [CLI guide](docs/guides/cli.en.md) · [Downloads](https://github.com/YannByte/wombat/releases) · [Feedback](https://github.com/YannByte/wombat/issues)

## Quick start

**Alpha: [`v1.0.0-alpha.9`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.9).**

### Install Wombat

Packages are available only for macOS arm64/x64 (Apple Silicon and Intel Macs).

To use `wombat` in the terminal, run the following command.

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.9
```

For Codex, install the plugin independently. Make sure `codex` is on your PATH, run the command below and select `$wombat:wombat` in a new conversation.

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --codex --version 1.0.0-alpha.9
```

### Ask your agent to improve a workflow

If your agent can run shell commands, tell it what you want to improve and what must still work.

> Use Wombat to improve my code review workflow. When an API changes, flag the affected callers and keep the existing security checks. Show me the proposed changes and how you would compare both workflows on the same patch. Wait for my approval before running trials. Leave the project files unchanged.

### Use the terminal

Open a new terminal in your project directory. Choose a starting point.

| Your goal | Start here |
|---|---|
| Find problems in the current configuration | `wombat diagnose` |
| See how to get a proposal for a specific goal | `wombat improve --help` |
| See how to compare your revision with the original | `wombat compare --help` |

By default, `wombat diagnose` runs local static checks. It lists what it checked and which issues to address first. You do not need an agent or an API key. It does not read session history, call a model, or run project Hooks or scripts.

If your shell cannot find `wombat`, check your PATH in the [installation guide](docs/guides/installation.en.md). If a command is missing, run `wombat --help` to see which commands your installation supports.

<a id="see-it-in-action"></a>

## What can you do with Wombat?

### Find recurring problems

Your agent tries the wrong test command, then succeeds with a different one. To see how often this happened, analyze Codex tasks that ended in this project in the last 30 days.

```sh
wombat diagnose --agent codex --history 30d
```

Check which tasks Wombat included and excluded, then inspect the failures and retries. The current configuration cannot tell you which instructions the agent loaded at the time. This command runs locally without a model. Wombat sends filtered steps and results to a model only if you specify `--model`.

### Check when a Skill triggers

Your agent skips a code review Skill when you ask for a patch review. It runs the Skill when you only want an explanation of a function.

Check the Skill definition and file references. Revise the description, then try both requests with each version. Check when the Skill triggered and whether the review caught the bug.

### Check that a change preserves required behavior

Give both review workflows a patch that breaks an existing caller. If the new workflow finds more affected callers but skips a security check, keep the original and revise the proposal.

### Turn a reminder into a test

> For each breaking change, tell users what will stop working and show them how to update their code.

Save this requirement with a release notes task. After you revise the workflow, try a release with a breaking change and one without. Check for missing migration steps and unnecessary warnings.

<a id="how-it-works"></a>

## Keep improving your agent

### 1. Choose a task you know well

Pick work you can judge, such as reviewing a patch, fixing a bug, or writing a report. Write down what should improve and what must keep working.

### 2. Try different approaches

Use `wombat improve` to request a proposal. You can limit changes to one instruction file or let Wombat consider several components together. If you already have a revision, use `wombat compare` to compare it with the original.

### 3. Test both versions on the same task

Add `--dry-run` to inspect the inputs, model, and budget first. Wombat runs the original and candidate versions in separate sessions with the same model and inputs.

| Question | Where to look |
|---|---|
| Is the configuration correct? | Check the static findings for problems with files, references, and dependencies. |
| What did the agent use? | Look in the execution trace for evidence that the agent loaded a Skill, called a tool, or ran a script. |
| Did the agent do a better job? | Compare the actions and final outputs from both trials against your acceptance criteria. |

Finding a Skill file during a static check cannot tell you whether the agent loaded it during the task. Even when you can confirm that it did, you still need the task results to judge the change.

### 4. Decide what to keep

Review the diff and the test results. If the evidence is incomplete, keep the original and try another task.

Wombat writes a revision to your project only when you explicitly apply it. If a file or dependency changes after review, Wombat reports a conflict. Keep the receipt so you can revert the change with `wombat undo`.

### 5. Reuse what you learned

- A **Case** saves the task, inputs, and acceptance criteria so you can run it again after your next change.
- A **Suite** groups cases so you can check how a change affects other tasks.
- A **Lesson** records a practice supported by evidence. Once you confirm it, Wombat can refer to it when proposing the next change.

## Supported agents

| Agent | Static checks | Isolated trials |
|---|:---:|:---:|
| Codex | ✓ | ✓ |
| DeepSeek Harness | ✓ | ✓ |
| Antigravity | ✓ | ✓ |
| Claude Code | ✓ | — |

For Claude Code, select history records manually. Run `wombat agents` to check local capabilities.

## Privacy and data

Wombat saves check results, execution records, reports, and change receipts locally.

Model-assisted diagnosis, trials, and model reviews can send selected materials to your model provider and incur charges. Remove credentials and unrelated private information first. Check the model and budget. See [Privacy and local data](docs/reference/privacy.en.md).

## Update

Rerun the corresponding installation command to update the Wombat CLI or the Codex plugin independently. Keep any options for a specific version or custom installation directory.

See the [installation guide](docs/guides/installation.en.md) for other update options.

## Documentation

[Installation and updates](docs/guides/installation.en.md) · [CLI guide](docs/guides/cli.en.md) · [Developer docs](docs/README.md) · [Contributing](.github/CONTRIBUTING.md) · [Security policy](.github/SECURITY.md)

## Help improve Wombat

If you write Skills, maintain agent workflows, or code with AI every day, share a recurring problem with us on [GitHub Issues](https://github.com/YannByte/wombat/issues).

- What would you like your agent to do better?
- What have you tried?
- How would you tell if a change helped?

Use sanitized inputs to reproduce the problem. Keep real conversations, private logs, and credentials out of issues. Report vulnerabilities privately under the [security policy](.github/SECURITY.md).

## Acknowledgments

- [Harness²](https://github.com/google-research/harness2) provided the method for automated Agent Harness improvement. Wombat also adapts its role prompts and domain guidance.
- [Pi](https://github.com/earendil-works/pi) inspired Wombat’s small core and plugin architecture.
- [Cordis](https://github.com/cordiverse/cordis) provides plugin registration, dependency injection, and lifecycle management.

## License

[MIT License](LICENSE) · [Third-party notices](licenses/THIRD_PARTY_NOTICES.md)

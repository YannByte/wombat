<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · Make Your Agent Work Better

English | [中文](README.zh-CN.md)

Wombat is an open-source CLI for improving your Agent Harness. It helps you find problems, revise workflows, and test changes on real tasks.

Whether you’re editing one Skill or rethinking your whole workspace, you can try different approaches on the same task. Compare what your agent actually did, decide what to keep, and reuse what worked.

[Quick start](#quick-start) · [CLI guide](docs/guides/cli.en.md) · [Downloads](https://github.com/YannByte/wombat/releases) · [Feedback](https://github.com/YannByte/wombat/issues)

<a id="see-it-in-action"></a>

## What can you do with Wombat?

### Write better Skills

You wrote a Skill for code review. Your agent sometimes skips it when you ask for a patch review. When you only want an explanation of a function, it launches into a full review.

Use Wombat to check the Skill definition and file references. Pick a few requests that should trigger the Skill and a few that shouldn’t. After you edit the description, try the same requests again and compare when the Skill triggers. For the review tasks, check whether the agent caught the problems in the patch.

### Improve an agent workflow

The instructions, Skills, Hooks, scripts, and tool settings in your workspace form your **Agent Harness**. When several parts need to work together, start with a specific goal.

> My agent often misses how an API change affects existing callers. Improve the review workflow and keep the current security checks and testing requirements.

Wombat can revise the review instructions, Skill, and supporting scripts together. Try both workflows on a patch that breaks an existing caller. Did the agent identify the affected code? Did it still run the required checks?

### Spend less time repeating yourself

If you give your agent the same reminder every time it writes release notes, turn that reminder into a requirement you can check again.

> For each breaking change, tell users what will stop working and show them how to update their code.

Save the task and the requirement. After you revise the release workflow, try a different set of changes. Include a fully compatible release to see whether the agent adds unnecessary migration instructions.

## Quick start

**Alpha: [`v1.0.0-alpha.7`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.7).**

### Install Wombat

Packages are available only for macOS arm64/x64 (Apple Silicon and Intel Macs).

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.7
```

### Check your workspace

Open a new terminal. Go to a project where you often use an agent and run this command.

```sh
wombat diagnose
```

The static check runs locally. You don’t need an agent or an API key. The check makes no model calls and runs no project Hooks or scripts.

The terminal lists issues and anything Wombat could not confirm. Copy the `wombat view` command from the output to inspect the evidence. If your terminal cannot find `wombat`, check your PATH with the [installation guide](docs/guides/installation.en.md).

### Ask your agent for help

Even if the static check finds no issues, you can start with a behavior you often have to correct. Give this request to an agent with shell access.

> Use the Wombat CLI to check the Agent Harness in this workspace. Rank potential improvements by impact. Explain the evidence and expected benefit for each. Leave the files unchanged and wait before starting any trials.

If you have a specific goal, describe it directly.

> Use the Wombat CLI to improve my code review Skill. I want it to catch compatibility problems and make fewer irrelevant suggestions. Show me the proposed changes, how you’ll test them, and the estimated session budget. Wait for my approval before starting trials.

Prefer the terminal? These commands list the available commands, local agent capabilities, and options for improving your Harness.

```sh
wombat --help
wombat agents
wombat improve --help
```

<a id="how-it-works"></a>

## Keep improving your agent

### 1. Choose a task you know well

Pick work you can judge, such as reviewing a patch, fixing a bug, or writing a report. Write down what should improve and what must keep working.

### 2. Try different approaches

Use `wombat improve` to request a proposal. You can limit changes to one instruction file or let Wombat consider several components together. If you already have a revision, use `wombat compare` to preview a comparison with the original.

### 3. Test both versions on the same task

Review the inputs, model, and budget. Replace `ID` with the ID from the comparison plan and run `wombat resume ID`. Wombat runs the original and candidate versions in separate sessions with the same model and inputs.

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

Wombat can also read Claude Code traces that you select. Run `wombat agents` to check local capabilities.

## Privacy and data

Wombat saves check results, execution records, reports, and change receipts locally.

Trials and model reviews can send selected materials to your model provider and incur charges. Remove credentials and unrelated private information first. Check the model and budget. See [Privacy and local data](docs/reference/privacy.en.md).

## Update

Rerun the installation command above to update the Wombat CLI. Keep any options for a specific version or custom installation directory.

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

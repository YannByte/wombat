<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat

中文 | [English](README.md)

**让你的 Agent 工作得更好**

Wombat 是一款用于改进 Agent Harness 的开源命令行工具。它帮你发现问题、改进工作流，并用真实任务验证改动是否有效。

从一份 Skill 到整个工作区，你都可以用同一项任务试跑不同方案。对照 Agent 的实际表现，决定保留哪些改动，把有效的做法留给下一次任务。

[快速开始](#quick-start) · [使用手册](docs/guides/cli.md) · [下载安装](https://github.com/YannByte/wombat/releases) · [反馈与建议](https://github.com/YannByte/wombat/issues)

<a id="see-it-in-action"></a>

## 用 Wombat 做什么

### 写出更好用的 Skill

你写了一份代码审查 Skill。让 Agent 审查补丁时，它有时会跳过这份 Skill。只是请它解释一段代码时，它却开始了完整的审查。

用 Wombat 检查 Skill 的定义和文件引用，再选几条应该触发和不该触发它的请求。修改描述后，用同一组请求比较两版的触发情况。对于应该触发的任务，再看 Agent 有没有找出补丁里的问题。

### 改进你的 Agent 工作流

项目里的指令、Skills、Hooks、脚本和工具配置共同构成了 **Agent Harness**。当它们需要配合时，可以从一个具体目标开始。

> 审查代码时，Agent 经常忽略接口改动对现有调用方的影响。帮我改进审查流程，同时保留已有的安全检查和测试要求。

Wombat 可以一起调整审查指令、Skill 和配套脚本。用一份会破坏现有调用的补丁对照新旧流程，看看 Agent 能否指出受影响的代码，以及原有的检查有没有遗漏。

### 减少反复纠正 Agent 的次数

如果每次写发布说明都要补上一句提醒，就把它变成下次可以复查的要求。

> 遇到不兼容的改动，请告诉用户哪些旧用法会失效，并给出可以直接替换的新写法。

保存这次任务和要求。改进发布流程后，换一份变更记录再试。也可以加入一个完全兼容的版本，看看 Agent 会不会多写一段不必要的迁移说明。

<a id="quick-start"></a>

## 快速开始

**Alpha 开发者预览版：[`v1.0.0-alpha.6`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.6)。**

### 安装 Wombat

目前仅提供 macOS arm64/x64 安装包，适用于 Apple 芯片和 Intel 芯片的 Mac。

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.6
```

### 检查你的工作区

打开新终端，进入经常使用 Agent 的项目目录，运行以下命令。

```sh
wombat check
```

静态检查在本机完成，无需安装 Agent 或配置 API Key。它不会调用模型，也不会执行项目中的 Hook 或脚本。

终端会列出发现的问题和无法确认的项目。复制结果中的 `wombat view` 命令查看依据。找不到 `wombat` 命令时，请按[安装指南](docs/guides/installation.md)检查 PATH。

### 让你的 Agent 帮你改进

即使静态检查没有发现问题，你也可以从一个经常需要纠正的行为开始。把下面这段话发给有终端执行权限的 Agent。

> 请用 Wombat CLI 检查当前工作区的 Agent Harness。按影响大小列出值得改进的地方，说明依据和预期效果。先不要修改文件或启动试跑。

有明确目标时，可以直接说出你希望改善什么。

> 请用 Wombat CLI 帮我改进代码审查 Skill。我希望它能找出兼容性问题，同时减少无关建议。先给我看改进方案、验证方法和预计消耗，等我确认后再试跑。

如果你更喜欢直接使用终端，以下命令分别列出可用命令、本机 Agent 的能力和改进选项。

```sh
wombat --help
wombat agents
wombat improve --help
```

<a id="how-it-works"></a>

## 持续改进你的 Agent

### 1. 选一个你熟悉的任务

挑一次你能判断结果好坏的工作，比如审查一份补丁、修复一个 Bug 或撰写报告。开始前，写下你希望改善的地方和必须保留的行为。

### 2. 尝试不同的改法

用 `wombat improve` 让 Wombat 提出修改建议。你可以只改一份指令，也可以让它同时考虑多个组件。已有自己的方案时，用 `wombat compare` 预览对照计划。

### 3. 用同一项任务检验效果

核对输入材料、模型和预算后，将 `ID` 换成对照计划返回的标识，执行 `wombat resume ID`。Wombat 使用相同的模型和输入，在独立会话中分别试跑原版和候选版。

| 你想知道什么 | 去哪里找答案 |
|---|---|
| 配置是否正确？ | 查看静态检查发现的文件、引用和依赖问题。 |
| Agent 实际使用了什么？ | 查看执行记录中加载 Skill、调用工具或运行脚本的证据。 |
| 任务完成得更好吗？ | 按验收条件对照两次试跑的实际操作和最终交付物。 |

静态检查找到 Skill 文件后，仍需核实它在任务中是否生效。即使执行记录能确认 Agent 加载了它，也要看任务结果才能判断改动是否有效。

### 4. 决定保留哪些改动

审阅差异和验证结果。证据不足时，可以保留原版，补充任务再试。

Wombat 只在你明确执行应用命令后才把修订写回项目。如果审阅后文件或依赖发生变化，Wombat 会报告冲突。保留应用回执，以便需要时用 `wombat undo` 撤销。

### 5. 把经验带到下一次改进

- **用例（Case）** 保存任务、输入和验收条件，下次修改后可以复跑。
- **回归集（Suite）** 把多个用例放在一起，检查改动对其他任务的影响。
- **经验（Lesson）** 记录有证据支持的做法。你确认后，Wombat 可以在下一次提出修改时参考它。

## 支持的 Agent

| Agent | 静态检查 | 隔离试跑 |
|---|:---:|:---:|
| Codex | ✓ | ✓ |
| DeepSeek Harness | ✓ | ✓ |
| Antigravity | ✓ | ✓ |
| Claude Code | ✓ | — |

Claude Code 还支持读取你指定的执行轨迹。运行 `wombat agents` 查看本机可用的能力。

## 隐私与数据

Wombat 在本机保存检查结果、执行记录、报告和修改回执。

试跑和模型评阅可能把选定的材料发送给你使用的模型服务并产生费用。开始前请移除凭据和无关的私人信息，核对模型和预算。详见[隐私与本地数据](docs/reference/privacy.md)。

## 更新

重新执行上面的安装命令，可以更新 Wombat CLI。保留指定版本或自定义安装目录的选项。

其他更新方式见[安装指南](docs/guides/installation.md)。

## 文档

[安装与更新](docs/guides/installation.md) · [CLI 使用手册](docs/guides/cli.md) · [开发者文档](docs/README.zh-CN.md) · [参与贡献](.github/CONTRIBUTING.zh-CN.md) · [安全政策](.github/SECURITY.zh-CN.md)

## 和我们一起改进 Wombat

如果你在写 Skill、维护 Agent 工作流，或每天用 AI 编程，欢迎在 [GitHub Issues](https://github.com/YannByte/wombat/issues) 分享一个你经常需要纠正的问题。

- 你希望 Agent 在哪件事上做得更好？
- 你试过哪些办法？
- 你怎样判断一次改进是否有效？

请用脱敏材料复现问题，不要上传真实对话、私人日志或凭据。安全漏洞请按[安全政策](.github/SECURITY.zh-CN.md)私下报告。

## 致谢

- [Harness²](https://github.com/google-research/harness2) 提供了自动改进 Agent Harness 的方法。Wombat 也改编了它的角色提示词和领域指导。
- [Pi](https://github.com/earendil-works/pi) 启发了 Wombat 的小内核与插件架构。
- [Cordis](https://github.com/cordiverse/cordis) 提供插件注册、依赖注入和生命周期管理。

## 许可证

[MIT License](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

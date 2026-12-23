<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 让你的 Agent 工作得更好

中文 | [English](README.md)

Wombat 是一款开源工具，帮你持续改进 **Agent Harness**，也就是项目中引导 Agent 工作的指令、Skill、Hook 和工具配置。

从一份 Skill 到整套工作流，你可以让 Wombat 找出问题、提出改进方案，也可以直接验证自己的改法。用同一项真实任务对照新旧两版的表现，决定保留哪些改动，再复用有效的做法。

[快速开始](#quick-start) · [使用示例](#see-it-in-action) · [使用手册](docs/guides/cli.md) · [下载安装](https://github.com/YannByte/wombat/releases) · [反馈与建议](https://github.com/YannByte/wombat/issues)

<a id="quick-start"></a>

## 快速开始

**Alpha 开发者预览版：[`v1.0.0-alpha.8`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.8)。**

### 安装 Wombat

目前仅提供 macOS arm64/x64 安装包，适用于 Apple 芯片和 Intel 芯片的 Mac。

在终端使用 `wombat`，运行以下命令。

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.8
```

在 Codex 中使用 Wombat，只需安装插件。确保终端能运行 `codex`，再执行以下命令。在新会话中选择 `$wombat:wombat`。

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --codex --version 1.0.0-alpha.8
```

### 让 Agent 帮你改进工作流

如果你的 Agent 能执行终端命令，可以直接告诉它你想改善什么、哪些行为必须保留。

> 请用 Wombat 帮我改进代码审查流程。API 变更时，我希望你能指出受影响的调用方，同时保留现有的安全检查。先给我看修改建议，以及怎样用同一份补丁对照新旧流程。等我确认后再试跑，不要改动项目文件。

### 在终端自己操作

在项目目录打开新终端，按目标选择起点。

| 你想做什么 | 从这里开始 |
|---|---|
| 找出当前配置中的问题 | `wombat diagnose` |
| 已有改进目标，查看如何生成建议 | `wombat improve --help` |
| 已有修改方案，查看如何对照两版 | `wombat compare --help` |

`wombat diagnose` 默认在本机做静态检查，列出检查范围和优先处理的问题。无需安装 Agent 或配置 API Key。它不读取历史会话，不调用模型，也不执行项目中的 Hook 或脚本。

若终端找不到 `wombat`，请按[安装指南](docs/guides/installation.md)检查 PATH。若缺少某条命令，请用 `wombat --help` 核对本机支持的操作。

<a id="see-it-in-action"></a>

## 用 Wombat 做什么

### 查找反复出现的问题

Agent 经常先跑错测试命令，换一条才成功。要知道这种情况在多少次任务中出现过，可以让 Wombat 在本机分析当前项目近 30 天内已结束的 Codex 任务。

```sh
wombat diagnose --agent codex --history 30d
```

先核对纳入和排除的任务，再查看失败和重试的记录。当前配置无法证明 Agent 当时加载了哪些指令。这条命令不调用模型。只有显式指定 `--model`，Wombat 才会把筛选后的步骤和结果交给模型分析。

### 检查 Skill 是否在合适的时候触发

你让 Agent 审查补丁，它却跳过了代码审查 Skill。你只想了解一个函数，它反而启动了审查。

先检查 Skill 的定义和文件引用。改完描述后，用同样的两条请求分别测试新旧两版。看 Skill 何时触发，再看审查时有没有找出补丁里的错误。

### 确认改进没有漏掉必要的检查

用一份会破坏现有调用的补丁试跑新旧两版审查流程。如果新版找出了更多受影响的调用方，却跳过了安全检查，就先保留原版，调整方案后再试。

### 把反复提醒的事变成测试

> 遇到不兼容的改动，请告诉用户哪些旧用法会失效，并给出可以直接替换的新写法。

把这条要求和撰写发布说明的任务一起保存。调整工作流后，用两份变更记录试跑，一份有不兼容的改动，另一份完全兼容。检查 Agent 是否漏写迁移步骤或多写了不必要的警告。

<a id="how-it-works"></a>

## 持续改进你的 Agent

### 1. 选一个你熟悉的任务

挑一次你能判断结果好坏的工作，比如审查一份补丁、修复一个 Bug 或撰写报告。开始前，写下你希望改善的地方和必须保留的行为。

### 2. 尝试不同的改法

用 `wombat improve` 让 Wombat 提出修改建议。你可以只改一份指令，也可以让它同时考虑多个组件。已有自己的方案时，用 `wombat compare` 直接对比两个版本。

### 3. 用同一项任务检验效果

需要先核对输入材料、模型和预算时，加上 `--dry-run`。Wombat 使用相同的模型和输入，在独立会话中分别试跑原版和候选版。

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

诊断 Claude Code 的历史任务时，只能手动选择记录。运行 `wombat agents` 查看本机可用的能力。

## 隐私与数据

Wombat 在本机保存检查结果、执行记录、报告和修改回执。

使用模型诊断、试跑和模型评阅可能把选定的材料发送给你使用的模型服务并产生费用。开始前请移除凭据和无关的私人信息，核对模型和预算。详见[隐私与本地数据](docs/reference/privacy.md)。

## 更新

重新执行对应入口的安装命令，分别更新 Wombat CLI 或 Codex 插件。保留指定版本或自定义安装目录的选项。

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

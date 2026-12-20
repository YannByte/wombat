<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 持续改进你的 Agent Harness

中文 | [English](README.md)

**精简了 `AGENTS.md`，Agent 还会跑完必要的测试吗？**

Wombat 是一个开源的 Agent Harness 优化框架。它帮助你改进工作区里的指令、Skills、Hooks、脚本和工具配置。用同一个真实任务对照修改前后的表现，再决定保留哪些改动。

[快速开始](#quick-start) · [对照一次改动](#see-it-in-action) · [优化策略](#how-it-works) · [参与贡献](.github/CONTRIBUTING.zh-CN.md)

<a id="quick-start"></a>

## 快速开始

**Alpha 开发者预览版：[`v1.0.0-alpha.6`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.6)。**

以下命令安装 Wombat CLI。你可以在终端直接运行，也可以请有命令执行权限的 Agent 代为运行。

macOS

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.6
```

进入项目目录，检查工作区配置。静态检查在本机运行，不调用模型，也不执行项目中的 Hooks 或脚本。

```sh
wombat check
```

例如，项目把验证命令改名后，Wombat 会指出 `AGENTS.md` 中仍在引用旧命令的行。如果检查结果支持修复，用结果中的两个 ID 运行 `wombat improve --from CHECK_ID:FINDING_ID`，也可以请 Agent 代办。

> 用 Wombat CLI 检查 AGENTS.md 里的脚本引用。给我看修复差异和依据，先不要改文件。

如果规则能确定唯一的修复方案，你会看到类似的差异。

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

静态复查可以确认脚本名存在。要知道 Agent 是否真的执行了验证，还需要看任务的执行记录。

用 `wombat system doctor --json` 检查安装状态。详见[安装指南](docs/guides/installation.md)和 [CLI 指南](docs/guides/cli.md)。

<a id="see-it-in-action"></a>

## 对照一次改动

你不需要先搭建一整套评测集。选一个经常需要纠正 Agent 的任务就能开始。比如，准备一份会让某个测试失败的补丁，以及运行该测试所需的代码和脚本。

> 用 Wombat CLI 帮我精简 AGENTS.md 里重复的测试说明。让 Agent 分别按新旧指令验证这份补丁。检查它是否运行了受影响模块的测试，并如实报告失败。先给我看试跑计划和预算。

执行 `wombat resume ID` 后，Wombat 用相同的模型和输入，在独立会话中分别运行原版和候选版。你可以对照实际执行的命令、测试输出和最终答复。

![在同一任务上对照原版和候选版。验证通过、审阅差异后再显式应用修改，否则保留原版。](assets/harness-comparison-zh.png)

即使候选版更短，只要 Agent 跳过了必要的测试，改动就没有达到你的要求。证据不足时，Wombat 会指出缺口。只有执行 `wombat apply` 才会写入工作区。若审阅后文件或依赖发生变化，Wombat 会报告冲突。应用后可凭回执撤销。

### 从一次纠正到持续改进

把任务、输入材料和验收条件保存为用例（**Case**），下次修改指令时就能复跑。再加入一份应该通过测试的补丁，组成回归集（**Suite**），检查 Agent 会不会误报失败。

你可以把有证据支持的做法确认为经验（**Lesson**）。Wombat 能在下一轮提出修改时参考这条经验。再用一份未参与优化的补丁检验它是否仍然适用。这就是 Wombat 探索递归自我改进（RSI）的方式。

<a id="how-it-works"></a>

## 优化策略

Wombat 通过统一的 `Improver` 接口接入不同策略。策略决定尝试哪些改法，框架管理可修改的文件、执行预算、验证证据和写入权限。

| 内置策略 | 何时使用 | 你会得到什么 |
|---|---|---|
| **Rules** | 脚本改名、引用失效等有明确规则的问题 | 有唯一修复方案时，在隔离副本中修复并复查原问题 |
| **Harness²** | 想一起改进指令、Skill、脚本、Hook 或子 Agent | Suggest 起草修订，Quick 与原版做一次对照，Full 试跑多种方案并回选交付物 |

已有自己的修改方案？可以直接对照原版评估。想开发新策略？可以从仓库中的 `Improver` 接口和内置实现入手。目前 CLI 仅支持表中的两种策略。

## 宿主与数据

当前仅发布 macOS arm64/x64 安装包，分别适用于 Apple 芯片和 Intel 芯片的 Mac。

Codex、DeepSeek Harness（DSH）和 Antigravity 支持隔离试跑任务。Claude Code 支持静态检查和读取你指定的执行轨迹。选择 Agent 前，运行 `wombat agents` 查看本机可用能力。

Wombat 在本机保存执行记录、报告和回执。试跑和模型评阅可能将选定材料发送给你使用的模型服务。开始前请移除凭据和无关文件。详见[隐私说明](docs/reference/privacy.md)。

## 更新

重新执行上面的安装命令，可以更新 Wombat CLI。保留指定版本或自定义安装目录的选项。

其他更新方式见[安装指南](docs/guides/installation.md)。

## 致谢

感谢以下开源项目的作者和贡献者。

- [Harness²](https://github.com/google-research/harness2) 提供了从提案、试跑到组合与回选的改进方法。Wombat 也改编了它的角色提示词和领域指导。
- [Pi](https://github.com/earendil-works/pi) 启发了 Wombat 的小内核设计。具体能力由插件提供。
- [Cordis](https://github.com/cordiverse/cordis) 负责插件注册、依赖注入和生命周期管理。

## 参与贡献

欢迎分享可复现的任务、提出新的优化策略或为更多 Agent 增加支持。提交示例前，请用脱敏材料复现问题，并写明希望改善的结果和必须保留的行为。

[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md) · [MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

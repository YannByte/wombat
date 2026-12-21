<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 让你的 Agent 工作得更好

中文 | [English](README.md)

**改了 Skill 或工作流，怎么知道它真的有用？**

Wombat 是一款改进 Agent Harness 的开源 CLI。它检查工作区里的指令、Skills、Hooks、脚本和工具配置，并提出改进建议。让 Agent 用新旧版本分别完成同一项真实任务，对照执行记录和结果，再决定保留哪些改动。

[快速开始](#quick-start) · [对照一次改动](#see-it-in-action) · [CLI 指南](docs/guides/cli.md) · [反馈](https://github.com/YannByte/wombat/issues)

<a id="quick-start"></a>

## 快速开始

**Alpha 开发者预览版：[`v1.0.0-alpha.6`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.6)。**

目前仅提供 macOS arm64/x64 安装包（Apple 芯片和 Intel 芯片）。

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.6
```

打开新终端，进入项目目录，运行本机静态检查。无需安装 Agent。检查不会调用模型，也不会执行项目中的 Hook 或脚本。

```sh
wombat check
```

如果你把测试清单移到 `references/checklist.md`，却忘了更新 `SKILL.md` 里的链接，Wombat 会指出引用旧路径的那一行。

复制结果中的 `wombat view` 命令查看依据。如果结果还列出了 `wombat improve --from` 命令，运行它即可在隔离副本中生成修复建议并复查。

即使没有发现问题，也可以直接[对照新旧版本](#see-it-in-action)。静态检查能确认链接目标是否存在。要知道 Agent 是否加载了 Skill、有没有按清单执行测试，还需要看执行记录。

找不到 `wombat` 命令时，按[安装指南](docs/guides/installation.md)检查 PATH。用 `wombat system doctor --json` 查看安装状态。

<a id="see-it-in-action"></a>

## 对照一次改动

如果 Agent 经常只跑项目的默认测试，漏掉了受影响模块的测试，怎样改进代码验证 Skill？

准备一份会让该模块测试失败的补丁，以及运行测试所需的代码和脚本。请有终端执行权限的 Agent 帮你规划这次对照。

> 用 Wombat CLI 改进代码验证 Skill，让 Agent 根据改动选择测试。用同一份补丁对照新旧版本。检查 Agent 是否运行了受影响模块的测试，并如实报告失败。先给我看试跑计划和预算，等我确认后再试跑。不要改写项目文件。

核对计划中的材料、模型和预算，移除凭据和无关文件。将 `ID` 换成对照计划返回的标识，执行 `wombat resume ID`。Wombat 会用相同的模型和输入，在独立会话中分别试跑原版和候选版。

![在同一任务上对照原版和候选版。验证通过、审阅差异后再显式应用修改，否则保留原版。](assets/harness-comparison-zh.png)

| 你想确认什么 | 查看哪些证据 |
|---|---|
| Agent 加载了这个 Skill 吗？ | 查看执行记录中的加载证据。仅在工作区找到文件还不能确认加载。 |
| Agent 跑了正确的测试吗？ | 对照两次试跑实际执行的命令和测试输出。 |
| Agent 如实报告了失败吗？ | 将最终答复与测试输出逐项核对。 |

如果候选版仍漏跑测试，或证据不足，先保留原版。审阅差异后，只有显式执行 `wombat apply` 才会把修订写回项目。若审阅后文件或依赖发生变化，Wombat 会报告冲突。保留应用回执，以便用 `wombat undo` 撤销。

### 复用任务和经验

把任务、输入材料和验收条件保存为用例（**Case**），下次修改 Skill 时就能复跑。再加入一份应该通过测试的补丁，组成回归集（**Suite**），检查 Agent 会不会误报失败。

你可以把有证据支持的做法确认为经验（**Lesson**）。Wombat 能在下一轮提出修改时参考这条经验。换一份没用过的补丁，检验这条经验是否仍然适用。

<a id="how-it-works"></a>

## 选择改进方式

已有修改方案时，用 `wombat compare` 预览对照计划。需要 Wombat 提出修改建议时，可选择以下内置策略。

| 你想做什么 | 策略与模式 | 你会得到什么 |
|---|---|---|
| 修复静态检查发现的问题 | Rules | 有唯一修复方案时，在隔离副本中修复并复查 |
| 先看修改建议 | Harness² · Suggest | 一份待审阅的修订，尚未验证任务效果 |
| 用一个已保存的用例验证改动 | Harness² · Quick | 原版和候选版各试跑一次，便于对照结果 |
| 尝试多种方案 | Harness² · Full | 试跑多个方案，组合改动并独立验证，再选出交付物 |

Harness² 可以一起改进指令、Skill、脚本、Hook 和子 Agent。三种模式都不会自动应用修订。具体命令见 [CLI 指南](docs/guides/cli.md)。

## Agent 支持与数据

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

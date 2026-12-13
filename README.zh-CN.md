<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 把一次任务的经验，变成下一次任务的改进

中文 | [English](README.md)

**Alpha 开发者预览版：[`v1.0.0-alpha.1`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.1)。**

**Wombat** 帮助你改进工作区的 **Agent Harness**，也就是 AI Agent 依赖的指令、Skills、Hooks、脚本和配置。检查配置问题，审阅候选修订，并按回执撤销已应用的改动。

[快速上手](#quick-start) · [查看示例](#see-it-in-action) · [工作机制](#how-it-works)

<a id="quick-start"></a>

## 快速上手

一条命令安装 Wombat 及其插件。安装插件需要本机已安装兼容版本的 Codex；通过 CLI 进行的工作区配置检查支持 Codex、Claude Code 和 DeepSeek Harness。

macOS 或 Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.1 --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Version 1.0.0-alpha.1 -Plugin
```

在工作区打开新的 Codex 对话，选择要执行的操作。

- **检查工作区配置：**通过 CLI 运行检查（或在新的 Codex 对话中输入 `$wombat:wombat 检查当前工作区的指令、Skills、Hooks 和脚本中是否存在失效引用。`），不调用模型也不执行工作区 Hooks 或脚本，即可检查 Codex、Claude Code 和 DeepSeek Harness 配置。
- **审阅并验证 Skill 改动。** 在对话中提供要修改的工作区 `SKILL.md` 和目标，审阅差异、验证发现与触发后再确认是否应用。

如果插件未出现，可运行 `wombat system doctor --json`。具体命令与配置方式见 [CLI 指南](docs/guides/cli.md)、[安装指南](docs/guides/installation.md)与[插件指南](docs/guides/plugin.md)。

<a id="see-it-in-action"></a>

## 检查与修复示例

在 Codex 对话中输入 `$wombat:wombat 检查并指出 AGENTS.md 中的失效脚本引用。` 有确定性修复时，Wombat 会显示带出处的差异。

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

确认后应用，再复查原发现。若目标或依赖在审阅后变化，Wombat 会报告冲突。需要撤销时使用应用回执。

<a id="how-it-works"></a>

## 工作机制

- **静态检查。** 检查 Codex、Claude Code 和 DeepSeek Harness 的工作区配置，覆盖指令、Skills、Hooks 和工作流引用。
- **共用候选。** 规则修复和单文件 Skill 改动复用同一套修订审阅、应用和撤销流程。
- **本地记录。** 检查证据、候选和回执保存在本机。详见[隐私说明](docs/reference/privacy.md)。

## 改进下一次任务

受 **Harness²** 启发，Wombat 通过任务对照实现递归自我改进（RSI）。例如，月报漏了来源，可以用同一份台账试验一处 Skill 改动，检查新月报能否补上来源，同时保留正确的数字。

- **对照结果。** 在 Codex 隔离会话中用同一模型和材料试跑原版与修订版，核对命令和文件。用 `wombat agents` 和 `wombat models --agent codex` 查看可用选项。可以另选模型或用当前对话提出改进。Claude Code 和 DSH 支持静态检查和读取指定轨迹。仅 Codex 支持隔离试跑。
- **复用经验。** 审阅证据，单独确认经验。换用下个月的台账，检查同一改法是否仍然有效。由你决定应用哪些改动。

当前源码的操作流程见 [CLI 指南](docs/guides/cli.md)。可以将任务收藏为 Case，固定 Harness 对比两个模型，并离线审阅结果。自动生成可复用的 Skill 仍在计划中。

## 平台

发行包支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。

## 更新

重新执行上面的安装命令，可以更新 Wombat 及其插件。保留指定版本或自定义安装目录的选项。

更新选项和仅更新运行时的方式见[安装指南](docs/guides/installation.md)。

## 帮助、贡献与许可证

[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md) · [MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

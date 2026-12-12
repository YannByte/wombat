<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 把一次任务的经验，变成下一次任务的改进

中文 | [English](README.md)

**正式版：[`v0.11.0`](https://github.com/YannByte/wombat/releases/tag/v0.11.0)。**

**Wombat** 帮助你改进工作区的 **Agent Harness**，也就是 AI Agent 依赖的指令、Skills、Hooks、脚本和配置。检查配置问题，审阅候选修订，并按回执撤销已应用的改动。

[快速上手](#quick-start) · [查看示例](#see-it-in-action) · [工作机制](#how-it-works)

<a id="quick-start"></a>

## 快速上手

一条命令安装 Wombat 及其插件。安装插件需要本机已安装兼容版本的 Codex；通过 CLI 进行的工作区配置检查支持 Codex、Claude Code 和 DeepSeek Harness。

macOS 或 Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

在工作区打开新的 Codex 对话，选择要执行的操作。

- **检查工作区配置：**通过 CLI 运行检查（或在新的 Codex 对话中输入 `$wombat:wombat 检查当前工作区的指令、Skills、Hooks 和脚本中是否存在失效引用。`），不调用模型也不执行工作区 Hooks 或脚本，即可检查 Codex、Claude Code 和 DeepSeek Harness 配置。
- **审阅 Skill 改动。** 在对话中提供要修改的工作区 `SKILL.md` 和目标，审阅差异后确认是否应用。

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

## 进行中的工作

Wombat 受 **Harness²** 启发，正在探索如何让 Agent Harness 递归自我改进（RSI）。目标是让已完成任务的证据指导下一次工作区改动。下面是计划中的能力。

- 评估用户自行编辑的 Skills 或模型升级
- 生成可复用的 Skills
- 为试跑支持更多执行宿主
- 跨任务复用经验

## 平台

发行包支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。

## 更新

重新执行上面的安装命令，可以更新 Wombat 及其插件。保留指定版本或自定义安装目录的选项。

更新选项和仅更新运行时的方式见[安装指南](docs/guides/installation.md)。

## 帮助、贡献与许可证

[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md) · [MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

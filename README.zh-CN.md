<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 让 Agent 在你的项目里越做越好

中文 | [English](README.md)

Wombat 是一个开源工具，用来改进 **Agent Harness**，也就是 Agent 在项目里工作所依赖的指令、Skills、工具和验证流程。

**从 Check 开始。** 找出工作区里的失效引用、缺失的验证入口和配置问题。每条发现都附来源和证据。能提出修复时，可以先审阅差异，再应用、复查或撤销。

[运行第一次检查](#quick-start) · [查看检查示例](#check-example)

<a id="quick-start"></a>

## 快速上手

**正式版：[`v0.11.0`](https://github.com/YannByte/wombat/releases/tag/v0.11.0)。**

插件需要受支持的本地 Agent。兼容性要求见[安装指南](docs/guides/installation.md)。

macOS 或 Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

在仓库根目录打开新的 Agent 对话，发送下面这条请求。

> $wombat:wombat 检查当前工作区的项目指令和 Skills，找出失效引用和缺失的验证入口。先给我看证据和可用的修复差异。

插件未出现时，可运行 `wombat system doctor --json`。通过结构化命令调用 Check 的方式见 [CLI 指南](docs/guides/cli.md)。

<a id="check-example"></a>

## 检查示例

一个项目的发布指令引用了 `verify:installation`。`package.json` 声明的入口是 `verify:install`。Check 将问题定位到 `AGENTS.md:3`，并给出以下修复差异。

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

审阅并授权应用后，复查同一个发现项，确认脚本引用已经能解析。应用回执可用于撤销。如果审阅过的文件在应用前发生变化，Wombat 会报告冲突。

## Check 能检查什么

| 范围 | 检查内容 |
|---|---|
| 项目指令与 Skills | 发现适用的指令和 Skill 清单，从引用所在文件出发解析本地路径。 |
| 工作流入口 | 检查明确的脚本路径、npm 和 pnpm 脚本引用，以及可静态确定的 Make 目标。 |
| Agent 配置 | 检查受支持的配置和 Hook 声明。实际加载、触发和生效权限需要各自的证据。 |
| DSH Bundle | 自动发现声明的 patch 入口，检查目标路径和 YAML 结构。 |

CLI 返回简短的 JSON 摘要，包含覆盖统计和部分排除项。完整报告留在本机，Agent 可以按文件、规则或单条发现获取所需证据。

在 [DeepSeek SuperAgent 原型仓库](https://github.com/deepseek-ai/dsh-superagent-prototype)实测时，Wombat 从根目录自动发现了 DSH Bundle patch、2 个源码 Skill、15 份提示词和 `scripts.check` 入口。在临时副本删除 patch 后，Check 将问题定位到了清单中的声明位置。

## 路线图

| 环节 | 状态 | 要解决的问题 |
|---|---|---|
| **Check** | 已实现 | 发现配置和引用问题，修复后复查。 |
| **Learn** | 规划中 | 将成功的做法和人工纠正沉淀为可复用的 Skill。 |
| **Improve** | 规划中 | 用同一个任务对照改动效果，并用结果指导下一次修订。 |

这三步指向 **Harness RSI**（递归自我改进）。每次任务都可能暴露一种更好的做法。Wombat 希望把这份经验保留下来，验证改动确实有用，再带到下一次任务。已有的受限试跑流程见[进阶指南](docs/guides/plugin.md#harness-trial)。

## 平台与数据

发行包支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。Check 在本机只读检查项目文件。报告和撤销记录保存在本机。[隐私说明](docs/reference/privacy.md)

## 更新

重新执行上面的安装命令，可以更新 Wombat 及其插件。保留指定版本或自定义安装目录的选项。

更新选项和仅更新运行时的方式见[安装指南](docs/guides/installation.md)。

## 帮助与贡献

[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md)

## 许可证

[MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

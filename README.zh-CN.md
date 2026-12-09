<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 让 Agent Harness 持续进化

中文 | [English](README.md)

Wombat 是一个用于检查和改进 Agent Harness 的开源本地插件。比如，Agent 每次发布都能打包，却总要你提醒它验证安装。Wombat 帮你查出发布指令引用的检查脚本是否还在，也能用同一个任务验证改写指令后，Agent 是否真的补上了这一步。

## 什么是 Harness？

同一个模型在不同项目里，能看到的上下文、能调用的工具、要遵守的规则和完成任务的标准都可能不同。这些围绕模型组织起来的工作环境和执行机制，合称 **Agent Harness**。

| 组成 | 在发布任务中的作用 |
|---|---|
| 项目指令 | 规定发布前必须验证安装 |
| 上下文与记忆 | 提供项目约定和上次安装失败的原因 |
| Skills | 把打包、安装和验证整理成可复用的流程 |
| 工具与 MCP | 提供构建命令和查询依赖的能力 |
| Hooks 与权限 | 决定何时触发检查、哪些操作需要批准 |
| 评估与反馈 | 用安装结果和启动测试判断交付是否合格 |

## 如何验证一次改进？

先用现有指令复现漏检，再拿同一份项目材料试跑候选指令。对照各次试跑的产物和执行记录，既要确认安装验证确实跑过，也要确认原有打包步骤仍然成功。如果原问题没有复现，就还无法判断改动是否有效。

## Harness RSI

Wombat 的长期目标是让 Harness 递归自我改进（Recursive Self-Improvement，RSI）。每次任务留下的结果和人工纠正都可以成为改进依据。经过验证和审阅的改动会影响下一次任务，而下一次的结果又能帮助 Agent 判断哪些经验值得保留、哪些规则还要调整。

```mermaid
flowchart TD
    A["Run a task · 执行任务"] --> B["Review evidence · 分析结果"]
    B --> C["Propose a change · 提出改动"]
    C --> D{"Trial shows improvement? · 对照试跑有改善吗？"}
    D -->|Yes · 有| E["Apply after approval · 审阅并批准后应用"]
    D -->|No or unclear · 无或待确认| B
    E -->|Next task · 后续任务| A
```

Wombat 将这个闭环拆成三个可以独立使用的环节。以发布任务为例，三者各自回答一个问题。

| 能力 | 要解决的问题 | 当前状态 |
|---|---|---|
| **Check** · 检查配置 | 发布指令引用的验证脚本是否存在？修复后能否通过复查？ | 已在 `main` 实现，尚未发布 |
| **Learn** · 复用经验 | 能否把这次成功的发布步骤和人工纠正整理成 Skill，供下次使用？ | 规划中，包含 Skill 生成与更新 |
| **Improve** · 对照验证 | 改动后，Agent 能否主动验证安装，同时保留原有打包步骤？ | 正式版支持项目指令的对照试跑 |

## 安装

**正式版：[`v0.9.0`](https://github.com/YannByte/wombat/releases/tag/v0.9.0)。**

安装前，先查看安装指南中支持的 Agent 和本地命令行要求。下面的命令安装正式版。

macOS 或 Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

安装完成后，在目标工作区打开新的 Agent 对话，调用 `$wombat:wombat`。插件未出现时，用 `wombat system doctor --json` 查看安装和发现状态。[安装指南](docs/guides/installation.md)

## 怎么用

### Check · 检查工作区（`main`）

Wombat 可以检查当前工作区中受支持的 Agent 配置。先做只读检查，结果会列出问题位置、判断依据和可用的修复差异。

> $wombat:wombat 检查项目指令和发布 Skill 引用的安装验证脚本是否存在。发现失效引用时，先给我看修复差异。

审阅差异并授权应用后，让 Wombat 复查原问题。需要撤销时，使用应用回执。Hook 是否实际触发、权限是否实际生效，需要宿主提供证据。[插件指南](docs/guides/plugin.md)

### Improve · 用真实任务验证指令改动

选一个能复现的任务，说明想改进什么、哪些步骤必须保留。Wombat 在相同条件下对照当前指令和候选改动，展示交付物、检查结果和文件差异。

> $wombat:wombat 用同一个本地发布任务比较当前指令和候选改动。检查是否补上安装验证，同时保留原有打包步骤。

审阅结果后再授权应用，并在新会话验证指令是否加载。该流程需要 Apple 芯片 Mac、已登录且受支持的本地 Agent，以及工作区根目录的 `AGENTS.md`。[试跑指南](docs/guides/plugin.md#harness-trial)

## 平台与数据

发行包支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。配置检查在本机执行。试跑时，Agent 会把选定材料发送给模型服务，报告和撤销记录保存在本机。[隐私说明](docs/reference/privacy.md)

## 更新

重新执行上面的安装命令，可以更新 Wombat 及其插件。保留指定版本或自定义安装目录的选项。

更新选项和仅更新运行时的方式见[安装指南](docs/guides/installation.md)。

## 帮助与贡献

反馈时说明遇到的问题和所用工具。可以省略私有日志。[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md) · [CLI 指南](docs/guides/cli.md)

## 许可证

[MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

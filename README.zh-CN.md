<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 把一次任务的经验，变成下一次任务的改进

中文 | [English](README.md)

**正式版：[`v0.11.0`](https://github.com/YannByte/wombat/releases/tag/v0.11.0)。**

**Wombat** 帮助你改进工作区的 **Agent Harness**，也就是 AI Agent 依赖的指令、Skills、Hooks、脚本和配置。先检查这些配置，再用能复现的任务验证调整项目指令是否有效。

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
- **运行 `AGENTS.md` 对照试跑（macOS arm64，使用已有 Codex 登录）：**打开新的 Codex 对话，输入 `$wombat:wombat 上次任务漏掉了一项必要检查。请为项目根目录 AGENTS.md 生成修订版，并与当前指令对照运行。`

如果插件未出现，可运行 `wombat system doctor --json`。具体命令与配置方式见 [CLI 指南](docs/guides/cli.md)、[安装指南](docs/guides/installation.md)与[插件指南](docs/guides/plugin.md)。

<a id="see-it-in-action"></a>

## 对照试跑示例

假设你的 AI Agent 在一次任务中漏掉了必要的验证步骤，你希望调整项目根目录的 `AGENTS.md`，同时不破坏原本正常的交付产出。直接在 Codex 对话中发起请求：

> $wombat:wombat 针对交付任务为项目根目录 AGENTS.md 生成修订版并与当前指令对照：确认验证命令实际执行、预期产出文件正常生成。

下面是一次对照试跑的示意结果。

```text
Trial · delivery-task (matched runs, project-root AGENTS.md)
---------------------------------------------------------------------------
Check                                     Current         Generated rev-1
---------------------------------------------------------------------------
[Improve] Verification command event      FAIL (omitted)  PASS (exit 0)
[Preserve] Expected output file           PASS            PASS (verified)
---------------------------------------------------------------------------
Result:   Review AGENTS.md diff (target improved, preserved check passed)
Records:  Local report saved · undo record created on apply
```

审阅并批准差异后，Wombat 才会写入工作区。应用试跑改动后，在新的 Codex 会话中验证指令加载。如果目标文件在审阅后发生变化，Wombat 会报告冲突。需要撤销时，使用本地回执。

静态检查可以定位 `AGENTS.md:3` 引用的失效脚本。证据足够时，Wombat 会给出如下修复差异。

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

<a id="how-it-works"></a>

## 工作机制

Wombat 将静态配置检查与对照指令试跑区分处理，并让所有改动共用同一套审阅、应用与撤销流程。

```text
  Task issue or workspace configuration drift
                    |
       +------------+------------+
       v                         v
  Static config check       Matched trial (Codex, macOS arm64)
  no model calls,           current AGENTS.md vs. generated revision
  no hook/script execution  command events and output files
       +------------+------------+
                    v
  [ Review exact diff -> Approve & apply -> Recheck or Undo ]
```

- **静态工作区检查：**通过 CLI 检查 Codex、Claude Code 和 DeepSeek Harness 配置，全程不调用模型，也不执行工作区中的 Hooks 或脚本。
- **对照指令试跑：**在 macOS arm64 上使用已有 Codex 登录，将项目根目录的当前 `AGENTS.md` 与 Wombat 生成的修订版进行对照执行，核对命令事件或产出文件，应用改动后，可以在新的 Codex 会话中验证指令加载。
- **审阅、复查与撤销：**建议修复在写入前均需人工审阅并在批准后应用；静态修复支持应用后复查，所有写入均支持撤销。
- **数据边界：**静态检查不发起任何模型调用；试跑会将选定材料发送至 Codex 模型服务，而报告与撤销记录保存在本地。详见[隐私说明](docs/reference/privacy.md)。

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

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

**Alpha 开发者预览版：[`v1.0.0-alpha.1`](https://github.com/YannByte/wombat/releases/tag/v1.0.0-alpha.1)。**

以下命令安装 CLI 和插件。插件需要本机已有兼容的 Codex。只使用 CLI 时，省略 `--plugin` 或 `-Plugin`。

macOS 或 Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --version 1.0.0-alpha.1 --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Version 1.0.0-alpha.1 -Plugin
```

进入项目目录，检查工作区配置。静态检查在本机运行，不调用模型，也不执行项目中的 Hooks 或脚本。

```sh
wombat check
```

例如，项目把验证命令改名后，Wombat 会指出 `AGENTS.md` 中仍在引用旧命令的行。要查看修复建议，在项目里新开一个 Codex 对话，输入以下请求。

> $wombat:wombat 检查 AGENTS.md 里的脚本引用。给我看修复差异和依据，先不要改文件。

如果规则能确定唯一的修复方案，你会看到类似的差异。

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

静态复查可以确认脚本名存在。要知道 Agent 是否真的执行了验证，还需要看任务的执行记录。

如果插件没有出现，运行 `wombat system doctor --json`。详见[安装指南](docs/guides/installation.md)、[插件指南](docs/guides/plugin.md)和 [CLI 指南](docs/guides/cli.md)。

<a id="see-it-in-action"></a>

## 对照一次改动

你不需要先搭建一整套评测集。选一个经常需要纠正 Agent 的任务就能开始。比如，准备一份会让某个测试失败的补丁，以及运行该测试所需的代码和脚本。

> $wombat:wombat 帮我精简 AGENTS.md 里重复的测试说明。让 Agent 分别按新旧指令验证这份补丁。检查它是否运行了受影响模块的测试，并如实报告失败。先给我看试跑计划和预算。

确认计划后，Wombat 用相同的模型和输入，在独立会话中分别运行原版和候选版。你可以对照实际执行的命令、测试输出和最终答复。

```mermaid
flowchart TD
    T["Same task, inputs and model"] --> A["Original Harness"]
    T --> B["Candidate Harness"]
    A --> C["Compare results and execution traces"]
    B --> C
    C --> D{"Goal met and required behavior preserved?"}
    D -->|Yes| E["Review the diff"]
    D -->|No or unclear| F["Keep the original"]
    E -->|Approve| G["Apply and save a receipt"]
    E -->|Decline| F
```

即使候选版更短，只要 Agent 跳过了必要的测试，改动就没有达到你的要求。证据不足时，Wombat 会指出缺口。只有你确认后才会写入工作区。若审阅后文件或依赖发生变化，Wombat 会报告冲突。应用后可凭回执撤销。

### 从一次纠正到持续改进

把任务、输入材料和验收条件保存为用例（**Case**），下次修改指令时就能复跑。再加入一份应该通过测试的补丁，组成回归集（**Suite**），检查 Agent 会不会误报失败。

你可以把有证据支持的做法确认为经验（**Lesson**）。Wombat 能在下一轮提出修改时参考这条经验。再用一份未参与优化的补丁检验它是否仍然适用。这就是 Wombat 探索递归自我改进（RSI）的方式。

<a id="how-it-works"></a>

## 优化策略

Wombat 通过统一的 `Improver` 接口接入不同策略。策略决定尝试哪些改法，框架管理可修改的文件、执行预算、验证证据和写入权限。

| 内置策略 | 何时使用 | 如何验证 |
|---|---|---|
| **Rules** | 脚本改名、引用失效等有明确规则的问题 | 有唯一修复方案时，在隔离副本中修复并复查原问题 |
| **Harness²** | 有明确目标，想让 Agent 探索多种指令或 Skill 改法 | 比较候选方案的任务结果，再对选出的修订做配对验证 |

已有自己的修改方案？可以直接对照原版评估。想开发新策略？可以从仓库中的 `Improver` 接口和内置实现入手。目前 CLI 仅支持表中的两种策略。

## 宿主与数据

发行包支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。

Codex、Claude Code 和 DeepSeek Harness（DSH）均支持静态检查和读取你指定的执行轨迹。目前只有 Codex 支持隔离试跑。运行 `wombat agents` 查看本机可用能力。

Wombat 在本机保存执行记录、报告和回执。试跑和模型评阅可能将选定材料发送给你使用的模型服务。开始前请移除凭据和无关文件。详见[隐私说明](docs/reference/privacy.md)。

## 更新

重新执行上面的安装命令，可以更新 Wombat 及其插件。保留指定版本或自定义安装目录的选项。

更新选项和仅更新运行时的方式见[安装指南](docs/guides/installation.md)。

## 参与贡献

欢迎分享可复现的任务、提出新的优化策略或为更多 Agent 增加支持。提交示例前，请用脱敏材料复现问题，并写明希望改善的结果和必须保留的行为。

[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md) · [MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

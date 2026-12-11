<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/wombat-logo-dark.svg">
    <img src="assets/wombat-logo-light.svg" alt="Wombat" width="80" height="56">
  </picture>
</p>

# Wombat · 让每一次 Agent Harness 改动，都有证据可依

中文 | [English](README.md)

> 模型升级后，项目里原有的规则哪些该留、哪些该删？精简一个 Skill 或改完 `AGENTS.md` 后，Agent 到底变好了，还是悄悄把原本正常的流程改坏了？

**Wombat** 运行在你当前的编码 Agent 中，用来验证、精简并持续进化当前工作区的 **Agent Harness**（指令、Skills、Hooks、脚本与配置）。它把任务问题、人工纠正和手动编辑转化为可验证、可审阅、可应用、可撤销的改动。

[快速上手](#quick-start) · [查看对照案例](#see-it-in-action) · [工作机制](#how-it-works)

## 为什么不再靠体感改 Harness

业务代码有单测和 CI，指挥 Agent 干活的指令和 Skills 却往往只能靠手改和盲猜。每当项目演进、流程调整或模型升级时，Wombat 用证据回答最关键的问题。

| 你正在面对的问题 | Wombat 如何用证据回答 |
|---|---|
| **精简后的 Skill 或指令，真的变好了吗？** | 把精简版作为候选，与原版在**同一任务快照、同一宿主、模型与权限**下对照运行，采纳前同时核对目标改善与原有流程回归。 |
| **模型升级后，哪些旧规则该留或该删？** | 绑定目标宿主与新模型，按固定验收条件重跑代表任务，用真实执行证据决定哪些旧约束可以安全精简、保留或重写。 |
| **改完项目 Harness，真实影响是什么？** | 分别核对目标改善与保留项是否回归，同时校验跨文件引用与实际加载，绝不依赖 Agent 的单方面自述。 |
| **反复人工纠正的经验，如何沉淀为可靠的 Skill？** | 从选定任务或人工纠正生成候选 Skill，在隔离新会话按真实目录布局验证发现、触发与产物，审阅通过后再写入工作区。 |

<a id="see-it-in-action"></a>

## 眼见为实

假设你精简了项目的发布 Skill 并准备切换到新模型，想确认更短的 Skill 依然会在交付前跑通安装验证，同时不破坏原有打包流程。直接在当前 Agent 对话里发起请求：

> $wombat:wombat 用上次的发布任务在新模型下对照验证我精简后的 release Skill：确认交付前完成安装验证，且打包产物照常生成。

Wombat 冻结任务快照、目标宿主与模型绑定以及验收条件，在隔离副本中分别运行基线与候选，并返回一份带证据的对照结论供你审阅。

```text
Evaluation · release-task (isolated, same snapshot & host binding)
---------------------------------------------------------------------------
Criterion                                 Baseline        Candidate (rev-2)
---------------------------------------------------------------------------
[Improve] Installation check ran          FAIL (omitted)  PASS (exit 0)
[Preserve] Release archive built          PASS            PASS (verified)
[Observe] Skill discovered & triggered    LOADED          LOADED & USED
---------------------------------------------------------------------------
Verdict:  Recommend candidate@rev-2 (target improved, no regression)
Evidence: Static checks passed · 2 independent checks · local traces saved
```

审阅确切 diff 并批准后才会写入工作区。如果目标文件在审阅后发生变化，Wombat 会报告冲突，不会覆盖你的编辑。每次写入都会返回撤销回执，验证结果也会带着出处沉淀为后续任务的经验。

遇到纯结构性问题（例如 `AGENTS.md:3` 引用了失效脚本或 Hook 指向缺失文件）时，Wombat 跳过模型试跑，直接用静态规则定位问题、给出最小修复 diff，并在应用后复查或按回执撤销。

```diff
-Run `pnpm run verify:installation`.
+Run `pnpm run verify:install`.
```

<a id="how-it-works"></a>

## 工作机制

无论你是验证精简、评估模型升级、把纠正沉淀成 Skill、探索更好的改法，还是排查工作区引用，所有入口都共享同一套循证闭环。

```text
  Task issue / human correction / manual edit / config drift
                              |
                              v
                 [ Versioned candidate revision ]
                              |
             +----------------+----------------+
             v                                 v
   Static rule checks                 Isolated evaluation
   config, references, hooks          same snapshot, host & model
             +----------------+----------------+
                              v
            [ Review exact diff -> Apply or Undo ]
                              |
                              v
     [ Verify loading & feed sourced lessons into next tasks ]
```

- **先候选，后验证。** 规则修复、Agent 提案和手写精简都绑定唯一修订号；改动内容一变即生成新修订，旧证据绝不张冠李戴。
- **证据匹配主张。** 静态规则判定文件与引用，宿主观察证明实际加载与触发，受控试跑验证任务表现；缺少证据时明确报告为未确认。
- **隔离试跑，审阅落盘，安全撤销。** 检查全程只读，试跑在隔离副本运行；只有确认确切 diff 后才写入工作区，核对文件前提并返回撤销回执。
- **经验跨任务复利（Harness RSI）。** 采纳的改动、落选的候选和人工约定都会连同适用条件、证据出处与反例保存下来，指导后续的检查、提案和验收条件。

## 四种独立入口

直接从你此刻面对的问题切入。每个场景都可以独立启动，底层共用同一套候选审阅、写入与撤销路径。

| 入口场景 | 对你的 Agent 说 | 你会得到什么 |
|---|---|---|
| **验证改动与精简** | “拿发布任务把精简后的 Skill 和原版对照一下。” | 同条件基线与候选对照、独立的目标改善与回归判定、可审阅 diff 和撤销回执。 |
| **评估模型升级** | “在新模型上重跑核心任务，看看哪些旧规则已经多余。” | 绑定目标模型的执行证据、保留项回归报告，以及可安全精简的候选修订。 |
| **经验沉淀为 Skill** | “把刚才的发布流程和我的纠正做成可复用 Skill。” | 带出处的去重候选 Skill、隔离新会话中的发现/触发/产物验证与安全写入。 |
| **排查工作区配置** | “检查指令、Skills、Hooks 和脚本入口有没有失效引用。” | 零模型静态检查（支持 Codex、Claude Code、DSH），低上下文 JSON 摘要加本机完整报告、最小修复 diff 与复查。 |

<a id="quick-start"></a>

## 快速上手

一条命令安装 Wombat 及其 Agent 插件。

macOS 或 Linux

```sh
curl -fsSL https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.sh | sh -s -- --plugin
```

Windows PowerShell

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YannByte/wombat/main/scripts/install/install.ps1))) -Plugin
```

在仓库根目录打开新对话，按你此刻最关心的问题直接开始：

- **验证精简或改动：**`$wombat:wombat 用发布任务对照验证我精简后的 AGENTS.md 和当前版本，检查是否存在回归。`
- **评估模型升级：**`$wombat:wombat 用核心任务在新模型下评估当前 Harness，找出可以安全精简的规则。`
- **沉淀为 Skill：**`$wombat:wombat 把本次任务的流程和我的纠正沉淀为 Skill，并在新会话验证它能被加载和触发。`
- **运行静态检查：**`$wombat:wombat 检查当前工作区的项目指令、Skills、Hooks 和验证入口，找出失效引用。`

插件未出现时，可运行 `wombat system doctor --json`。结构化调用和更多选项见 [CLI 指南](docs/guides/cli.md)与[安装指南](docs/guides/installation.md)。

## 多宿主、本机隐私与更新

Wombat 将同一套工作区改进流程接入 Codex、Claude Code、DSH 等编码 Agent 宿主。各宿主分别报告可观测能力与缺口，共享的指令或 Skill 也可按目标宿主独立验证。

Wombat 在本机运行，无需常驻后台服务，支持 macOS arm64/x64、Linux glibc arm64/x64 和 Windows x64。任务快照、执行轨迹、完整报告、经验和撤销回执全部留在本机。详见[隐私说明](docs/reference/privacy.md)。

重新执行上面的安装命令即可更新 Wombat 及其插件，并保留自定义版本或安装目录选项。更新选项见[安装指南](docs/guides/installation.md)，详细流程见[插件指南](docs/guides/plugin.md)。

## 帮助、贡献与许可证

[问题反馈](https://github.com/YannByte/wombat/issues) · [安全政策](.github/SECURITY.zh-CN.md) · [源码构建与贡献](.github/CONTRIBUTING.zh-CN.md) · [MIT](LICENSE) · [第三方声明](licenses/THIRD_PARTY_NOTICES.md)

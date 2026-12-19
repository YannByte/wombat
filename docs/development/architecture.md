# Wombat 架构

中文 | [English](architecture.en.md)

Wombat 是工作区 Harness 改进框架，采用本地 TypeScript 模块化单体架构。[核心插件](../decisions/proposed/architecture/2026-12-13-core-plugins.md)定义领域契约并组合能力，能力插件提供实现。资产与写入规则见 [Workspace](../../plugins/workspace/README.zh-CN.md)。

## 核心模块和依赖方向

箭头由调用方指向它需要的公开服务。

```text
Improvement → Evaluation → Workspace
Improvement → Workspace
```

| 核心插件 | 负责的决定 | 保存的记录 |
|---|---|---|
| Workspace | 哪些资产生效，哪个修订获准写入或撤销 | Harness、HarnessAsset、Revision、Task、Case、Suite、Fixture、Lesson、Receipt |
| Evaluation | 任务完成得怎样，哪些结果可比，质量、行为和效率如何变化 | Plan、Trial、Assessment、Comparison，执行证据和运行进度 |
| Improvement | 管理探索与尝试，核验授权、预算和结果，封存并返回结果 | Exploration、Attempt、可选的 Selection |

Workspace 通过来源 Agent 插件读取选定任务，Evaluation 管理试跑。两者各存执行记录，入口传引用，来源方核验。重评保留原判定。

## 按任务装配

[CLI](../decisions/proposed/architecture/2026-12-17-cli-only.md) 是唯一入口。具名命令调用内部[操作](../decisions/proposed/architecture/2026-12-13-host-operations.md)。CLI 按引用衔接步骤，从同一结果生成文本和结构化摘要。插件声明影响，Runtime 绑定处理器并限制能力。业务模块逐次核验范围，写回和撤销须显式调用。

| 任务 | 需要的核心插件 | 按需绑定的能力 |
|---|---|---|
| 查看配置 | Workspace | Agent 插件、Storage |
| 静态检查与复查 | Workspace | Rules、Agent 插件、Storage |
| 审阅、应用、撤销 | Workspace | 存储、锁和受控文件操作。入口按需取得确切修订的独立对照证据。Workspace 核对权限、累计差异或回执 |
| 查询状态、生成报告 | 记录所属插件的读取服务 | Storage，生成报告另取 Renderer |
| 重评归档证据 | Evaluation | Storage、所选 Evaluator，按需绑定评阅 Agent |
| 验证触发、比较版本、运行回归集 | Workspace、Evaluation | 按需使用 Rules 检查前提、Executor 试跑、Evaluator 判定 |
| 运行改进 | Workspace、Improvement，按需加 Evaluation | 选用 Rules 或 Harness²。按需装配检查、执行与评阅能力 |

报告只读已提交结果。外部基准在选择封存后独立评分，提案方看不到裁判结果。

## Runtime 与插件

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.md) 用 Cordis 装配服务。Binding 固定插件、行为修订号和有效配置。

每个插件[独立成包](../decisions/proposed/architecture/2026-12-19-plugin-packages.md)，包内可按需启停多个 Cordis 组件。

按请求用 `ctx.use` 注册组件。Cordis 按依赖启停服务，Fiber 就绪后派发。子作用域复用服务，隔离会话、进程和副本。RunContext 传递取消、时限、进度和预算。

### 选择 Agent 和模型

Agent 插件声明可用性、模型、Harness、轨迹和会话能力。默认以执行方为目标。Evaluation 对照时固定 Agent、模型、推理强度和速度。Improvement 独立选择 Agent 和模型，也可接收当前对话的提案、组合或复盘。

Runtime 定义 Session 和结构化调用接口，按角色核验 AgentSelection，禁止静默替换。Cordis 为 Executor 绑定执行会话，为改进和评阅绑定只读会话。支持 DSH 执行、Codex 改进和评阅。

原生静态解析归对应 Agent 插件。Workspace 据此组织[资产及依赖](../decisions/proposed/architecture/2026-12-13-harness-assets.md)。修订固定改动和依赖，Evaluation 分别记录装配、加载和结果。

## 静态检查与规则修复

[Rules](../decisions/proposed/architecture/2026-12-14-rule-based-improvement.md) 的 `check` 从 Workspace 读取事实，保存覆盖与发现。`read` 只读原记录，`recheck` 重新取证。三者无需探索或模型。作为 Improver，Rules 提出确定性修复并复查隔离修订。Harness² 可按需请求检查。评测需要静态前提时由调用方交付核验依据，Evaluation 核对后试跑。

## 独立评测

[评测模型](../decisions/proposed/architecture/2026-12-13-evaluation-model.md)分开执行与判定。Plan 冻结任务、条件和规则。每个 Trial 对应一份 ExecutionSpec。Executor 隔离执行，封存 SessionTurn 和交付物后清理副本。Evaluation 核对 ExecutionResult 并返回证据引用，按需核验 Evaluator 判定并写入 Assessment。

Comparison 对齐判定或盲比匿名交付物。按用例和重复编号配对，先汇总单个用例，再等权汇总同口径用例，单列覆盖缺口。分别衡量质量、行为和效率。重评和对照可复用已核验材料。单次与批量运行共用进度、取消和检查点管理。

## 改进过程与方法

[Improvement](../decisions/proposed/architecture/2026-12-14-improvement-contract.md) 用 Exploration 管理一次改进，冻结目标、范围、保留项、反馈、验证要求、预算和改进 Harness。每个 Attempt 记录一个改法，按实际进度关联修订与验证依据。方法进度随检查点保存。

Cordis 为每次探索绑定一个 Improver。方法通过受限接口组织尝试并交回建议，Improvement 核验并封存。方法解释配置、检查点中的恢复位置和尝试注解，决定送验哪次尝试或提交哪些交付物参与回选。核心分开记录尝试与角色调用，核对归属、预算和验证条件。读取记录无需加载方法插件。

[Harness²](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.md) 先试跑原版 K 次，再按以下步骤推进。

1. **Propose** 并行提出通用和领域改法，Workspace 登记修订。
2. **Probe** 请求 Evaluation 隔离试跑，返回 Trial、证据引用与确定性检查，默认不打分。
3. **Compose** 依据差异、轨迹与交付物决定合并、采用或保留。Workspace 核定修订后再做一次 Probe。

顺序探索继承上步组合与历史。并行探索的 K 个组合方共享 2K 份候选结果。结束只回选组合交付物，多份由 Evaluation 盲比。Improvement 核验建议，封存 Selection。

Harness² 回选后直接交付入选试跑的文件引用和来源。探索到此结束。外部评测按引用对原始文件评分。用户若要采用修订，可另行对照原版和确切修订、审阅后显式应用。独立评测与获准的反思均不改变回选。

## 运行、存储与恢复

[本地存储插件](../decisions/proposed/architecture/2026-12-13-workspace-storage.md)为每个项目提供独立存储，各模块定义自己的存储端口。Case、Suite 和 Lesson 文件定义当前内容，快照固定运行输入，`workspace.db` 记录绑定、装配指纹、进度、消耗、证据引用和范围。Lesson 修改后须重新确认。

EvaluationRun、SuiteRun 和 Exploration 各自保存 RunState。父运行按阶段预留额度，按子运行新增消耗结算。并行时间只计一次，暂停冻结余额。中断时停止派发，限时回收。恢复时 Runtime 核对绑定指纹并重建作用域。业务模块取得租约，复核授权和冻结条件，只补缺口。条件变化时保留历史，另建计划或探索。查询和订阅不重放工作。

跨模块调用先记操作标识和输入指纹。所属插件发布材料、提交记录并返回引用。调用方保存引用再推进检查点，中断后按原标识找回结果。

## 源码组织与依赖

Runtime 通过接口访问外部能力。Storage 管理文件、事务和租约。目录布局如下。

```text
runtime/
protocol/
packages/
  agent-support/
plugins/
  workspace/   evaluation/   improvement/   storage/
  agents/
    codex/   claude-code/   dsh/
  executors/
    isolated/
  evaluators/
    deterministic/   content/   blind/
  improvers/
    harness2/   rules/
  renderers/
    html/
apps/cli/
```

`plugins/` 末级目录成包，`packages/` 放内部库。工作区 Skill 仍是改进对象。

`protocol/` 定义可移植契约。入口校验请求和结果，插件校验参数、对象和存储记录。Runtime 只引用通用错误和运行状态。Improvement 管改进预算，Evaluation 管独立评测范围。基线计划只存关联指纹，入口核对后附上改进计划。

核心插件通过 `index.ts` 公开接口。`services/` 调用 `domain/` 的规则并使用 `ports/` 定义的窄接口。能力插件实现端口。跨插件只用公开契约，禁止导入对方实现或直读其存储。

仅 Runtime 装配代码和各插件的 `plugin.ts` 可引用 Cordis。仅 CLI 装配入口知道全部内置插件。领域模型、业务服务、公开协议和持久化记录都与 Cordis 无关。开发检查见[交付流程](workflow.md)。

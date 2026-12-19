# Wombat 架构

中文 | [English](architecture.en.md)

Wombat 用本地 TypeScript 模块化单体改进工作区 Harness。[核心插件](../decisions/proposed/architecture/2026-12-13-core-plugins.md)定义领域契约并组合能力，能力插件提供实现。资产与写入规则见 [Workspace](../../plugins/workspace/README.zh-CN.md)。

## 核心模块和依赖方向

箭头指向被调用的公开服务。

```text
Improvement → Evaluation → Workspace
Improvement → Workspace
```

| 核心插件 | 负责的决定 | 保存的记录 |
|---|---|---|
| Workspace | 哪些资产生效，哪个修订获准写入或撤销 | Harness、HarnessAsset、Revision、Task、Case、Suite、Fixture、Lesson、Receipt |
| Evaluation | 任务质量、行为、效率和结果可比性 | Plan、Trial、Assessment、Comparison、证据与进度 |
| Improvement | 组织尝试，核验授权、预算与结果，封存交付 | Exploration、Attempt、可选 Selection |

Workspace 经来源 Agent 读取任务，Evaluation 管试跑。各存记录，入口传引用，来源方核验。重评保留原判定。

## 按任务装配

[CLI](../decisions/proposed/architecture/2026-12-17-cli-only.md) 是唯一入口，具名命令调用内部[操作](../decisions/proposed/architecture/2026-12-13-host-operations.md)。按引用串联步骤，文本和结构化摘要同源。插件声明影响，Runtime 绑定处理器并限制能力。业务模块逐次核验范围，写回和撤销须显式调用。

| 任务 | 核心插件 | 按需绑定 |
|---|---|---|
| 查看配置 | Workspace | Agent 插件、Storage |
| 静态检查与复查 | Workspace | Rules、Agent 插件、Storage |
| 审阅、应用、撤销 | Workspace | 存储、锁和受控文件操作。入口按需取得确切修订的独立对照证据。Workspace 核对权限、累计差异或回执 |
| 状态与报告 | 记录所属插件 | Storage，报告另用 Renderer |
| 重评归档证据 | Evaluation | Storage、所选 Evaluator，按需绑定评阅 Agent |
| 触发验证、版本对照、回归 | Workspace、Evaluation | Rules 查前提，Executor 试跑，Evaluator 判定 |
| 改进 | Workspace、Improvement，按需加 Evaluation | Rules 或 Harness²，按需检查、执行与评阅 |

报告只读已提交结果。外部基准在选择封存后独立评分，提案方看不到裁判结果。

## Runtime 与插件

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.md) 用 Cordis 装配服务。Binding 固定插件、行为修订号和有效配置。

插件[独立成包](../decisions/proposed/architecture/2026-12-19-plugin-packages.md)，组件可独立启停。

每次请求用 `ctx.use` 注册，按依赖启停，Fiber 就绪后派发。子作用域复用服务，隔离会话、进程和副本。RunContext 传递取消、时限、进度和预算。

### 选择 Agent 和模型

Agent 声明可用性、模型、Harness、轨迹和会话能力。默认目标为执行方。Harness 对照固定 Agent、模型、推理强度与速度。改进方另选 Agent 和模型，也可由当前对话提交提案、组合或复盘。

Runtime 定义 Session 和结构化调用，按角色核验 AgentSelection，禁止静默替换。Executor 使用执行会话，改进与评阅各用只读会话，可选 Codex。

Agent 插件解析原生配置，Workspace 据此组织[资产及依赖](../decisions/proposed/architecture/2026-12-13-harness-assets.md)。修订固定改动和依赖，Evaluation 分别记录装配、加载和结果。

## 静态检查与规则修复

[Rules](../decisions/proposed/architecture/2026-12-14-rule-based-improvement.md) 用 `check` 读取 Workspace 事实并保存覆盖与发现，`read` 读原记录，`recheck` 重新取证，均无需探索或模型。作为 Improver 可提出确定性修复并复查隔离修订。Harness² 可请求检查。有静态前提时，Evaluation 在试跑前核验调用方提供的证据。

## 独立评测

[评测模型](../decisions/proposed/architecture/2026-12-13-evaluation-model.md)分开执行与判定。按[执行环境提案](../decisions/proposed/architecture/2026-12-19-execution-environment.md)，Local 自动发现并复用获准工具，仅 `WOMBAT_TOOLS` 可覆盖路径。Evaluation 核验 Agent 与环境，Plan 冻结任务、规则和关键条件，未知项单列。

Executor 按 ExecutionSpec 为每个 Trial 创建隔离副本，只向 Agent 传递受限的 SessionEnvironment。Codex 核验原生隔离，DSH 可委托环境执行命令。Executor 封存 SessionTurn 和交付物后释放副本。Evaluation 核对 ExecutionResult，返回证据引用，按需核验 Evaluator 判定并写入 Assessment。

Comparison 对齐判定或盲比匿名交付物。按用例和重复编号配对，先按用例汇总，再等权汇总可比用例，单列缺口。质量、行为和效率分计。重评与对照可复用已核验材料。单次与批量共用进度、取消与检查点。

## 改进过程与方法

[Improvement](../decisions/proposed/architecture/2026-12-14-improvement-contract.md) 用 Exploration 管理一次改进，冻结目标、范围、保留项、反馈、验证要求、预算和改进 Harness。每个 Attempt 记录一个改法，按实际进度关联修订与验证依据。方法进度随检查点保存。

每次探索绑定一个 Improver。方法解释配置、恢复位置和尝试注解，经受限接口组织尝试、送验和提名交付物。Improvement 分别记录尝试与角色调用，核对归属、预算和验证条件，核验并封存建议。查询无需方法插件。

[Harness²](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.md) 先试跑原版 K 次，再按以下步骤推进。

1. **Propose** 并行提出通用和领域改法，Workspace 登记修订。
2. **Probe** 请求 Evaluation 隔离试跑，返回 Trial、证据引用与确定性检查，默认不打分。
3. **Compose** 依据差异、轨迹与交付物决定合并、采用或保留。Workspace 核定修订后再做一次 Probe。

顺序探索继承上步组合与历史。并行探索的 K 个组合方共享 2K 份候选结果。结束只回选组合交付物，多份由 Evaluation 盲比。Improvement 核验建议，封存 Selection。

Harness² 回选后直接交付入选试跑的文件引用和来源。探索到此结束。外部评测按引用对原始文件评分。用户若要采用修订，可另行对照原版和确切修订、审阅后显式应用。独立评测与获准的反思均不改变回选。

## 运行、存储与恢复

[本地存储插件](../decisions/proposed/architecture/2026-12-13-workspace-storage.md)按项目隔离，各模块定义存储端口。当前内容以 Case、Suite 和 Lesson 文件为准，快照固定输入，`workspace.db` 记录绑定、装配指纹、进度、消耗、证据引用和范围。Lesson 修改后须重新确认。

EvaluationRun、SuiteRun 和 Exploration 各自保存 RunState。父运行按阶段预留额度，按子运行新增消耗结算。并行时间只计一次，暂停冻结余额。中断时停止派发，限时回收。恢复时 Runtime 核对绑定指纹并重建作用域。业务模块取得租约，复核授权和冻结条件，只补缺口。条件变化时保留历史，另建计划或探索。查询和订阅不重放工作。

跨模块先记操作标识和输入指纹。所属插件发布材料、提交记录、返回引用。调用方保存后推进检查点，中断后按原标识恢复。

## 源码组织与依赖

Runtime 通过接口访问外部能力。Storage 管理文件、事务和租约。目标目录如下。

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
  environments/
    local/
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

核心插件从 `index.ts` 公开契约。`services/` 调用 `domain/` 规则和 `ports/` 窄接口。能力插件实现端口。跨插件只用公开契约，禁止导入实现或直读存储。

仅 Runtime 装配代码和各插件的 `plugin.ts` 可引用 Cordis。仅 CLI 装配入口知道全部内置插件。领域模型、业务服务、公开协议和持久化记录都与 Cordis 无关。开发检查见[交付流程](workflow.md)。

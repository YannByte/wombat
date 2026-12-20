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
| Workspace | 生效资产、任务来源与写入授权 | Harness、HarnessAsset、Revision、Task、Case、Suite、Fixture、Lesson、Receipt |
| Evaluation | 运行试跑，核验证据与可比性 | Plan、Trial、Assessment、Comparison、证据与进度 |
| Improvement | 组织尝试，核验授权、预算与结果，封存交付 | Exploration、Attempt、可选 Selection |

入口传引用，来源方核验。重评保留原判定。

## 按任务装配

[CLI](../decisions/proposed/architecture/2026-12-17-cli-only.md) 是唯一入口，具名命令调用[操作](../decisions/proposed/architecture/2026-12-13-host-operations.md)。步骤传引用，文本和结构化摘要同源。插件声明影响，Runtime 绑定处理器并限制能力。业务模块逐次核验范围，写回和撤销须显式调用。

| 任务 | 核心插件 | 按需绑定 |
|---|---|---|
| 查看配置 | Workspace | Agent 插件、Storage |
| 静态检查与复查 | Workspace | Rules、Agent 插件、Storage |
| 审阅、应用、撤销 | Workspace | 存储、锁、受控文件操作。入口按需取确切修订的独立对照证据。核对权限、累计差异或回执 |
| 状态与报告 | 记录所属插件 | Storage |
| 重评归档证据 | Evaluation | Storage、Scorer，按需绑定评阅 Agent |
| 触发验证、对照、回归 | Workspace、Evaluation | 按需绑定 Evaluator、Scorer |
| 改进 | Workspace、Improvement，按需加 Evaluation | Rules 或 Harness² |

报告只读已提交结果。提案方看不到外部评分。

## Runtime 与插件

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.md) 用 Cordis 装配服务。Binding 固定插件、行为修订号和有效配置。

[插件包](../decisions/proposed/architecture/2026-12-19-plugin-packages.md)按职责、替换需求和依赖划分。组件按需启停。

每次请求用 `ctx.use` 注册，按依赖启停，Fiber 就绪后派发。子作用域复用服务，隔离会话、进程和副本。RunContext 传递取消、时限、进度和预算。

### 选择 Agent 和模型

Agent 声明可用性、模型、Harness、轨迹和会话能力。默认目标为执行方。Harness 对照固定交互方式和版本、Agent、模型、推理强度与速度。改进方另选 Agent 和模型，也可由当前对话提交提案、组合或复盘。

Runtime 定义 Session 和结构化调用，逐角色核验 AgentSelection，禁止静默替换。改进和评阅各用只读会话。

Agent 插件解析原生配置，Workspace 据此组织[资产及依赖](../decisions/proposed/architecture/2026-12-13-harness-assets.md)。修订固定改动和依赖，Evaluation 分别记录装配、加载和结果。

## 静态检查与规则修复

[Rules](../decisions/proposed/architecture/2026-12-14-rule-based-improvement.md) 用 `check` 查 Workspace 并记录覆盖与发现，`read` 读原记录，`recheck` 重新取证，均无需探索或模型。作为 Improver 可提出确定性修复并复查隔离修订。Harness² 可请求检查。Evaluation 试跑前核验静态前提证据。

## 独立评测

[Evaluator](../decisions/proposed/architecture/2026-12-19-evaluation-boundaries.md) 规定采样、配对、评分和复核。Evaluation 核验约束、能力和预算，冻结 [Plan](../decisions/proposed/architecture/2026-12-13-evaluation-model.md)。未知项单列。[Local](../decisions/proposed/architecture/2026-12-19-execution-environment.md) 自动发现获准工具，仅 `WOMBAT_TOOLS` 可覆盖路径。Codex 核验原生隔离，DSH 可委托环境执行命令。

[试跑组件](../decisions/proposed/architecture/2026-12-19-evaluation-trial-lifecycle.md)独占可写会话，原样提交一次任务，分开传递冻结组件和任务文件。Agent 管理工具循环。Codex 和 DSH 隔离装配角色与 Hook，用 Local 沙箱，按组件哈希回传完成证据。关闭会话后封存证据、释放副本。Skill 探测用原生发现和只读会话。

标准 Scorer 按需绑定确定性检查、内容评分和盲比版本。标准 Evaluator 归约用例内重复，等权汇总可比用例。Evaluation 按样本核验覆盖、差值和结论，保存 Assessment 或 Comparison。重评复用证据。缺口单列，质量、行为、效率分计。单次与批量共用进度、取消和检查点。

## 改进过程与方法

[Improvement](../decisions/proposed/architecture/2026-12-14-improvement-contract.md) 按探索冻结目标、范围、保留项、反馈、验证要求、预算和改进 Harness。Attempt 关联改法、修订与证据。检查点保存进度。

每次探索由一个 Improver 按配置、检查点与注解组织尝试。Improvement 分别记录尝试和角色调用，核验归属、预算和验证条件后封存。查询无需方法插件。

[Harness²](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.md) 按模式决定停止位置。内置模板与领域提示词随 CLI 发布，Improvement 冻结标识与指纹。执行方不可见。

- **Suggest** 依据获准材料沿一个方向提案（Propose），Workspace 登记修订。无需基线，行为未验证。
- **Quick** 由 Evaluation 隔离试跑（Probe）单个候选，对照基线，默认只做确定性检查。
- **Full** 基于 K 份独立基线并行提出通用和领域改法。候选试跑后，组合方（Compose）据差异、轨迹和产物合并、采用或保留，再独立试跑。顺序探索继承上步组合与历史，并行时 K 位组合方共享 2K 份候选结果。

Improvement 按角色索引材料，视图内去重，Runtime 按需读取。提案可用真实轨迹。升级模式另建关联探索，复核提案输入。Evaluation 核验试跑可比性，只补缺口。

仅 Full 回选组合产物。多份时 Evaluation 按公开检查项请求 Scorer 盲比。Improvement 核验并封存 Selection，交付原件引用与来源。外部评分用原件。独立评测与获准反思不改变回选。写回须另行审阅授权。

## 运行、存储与恢复

[本地存储插件](../decisions/proposed/architecture/2026-12-13-workspace-storage.md)按项目隔离，各模块定义存储端口。当前内容以 Case、Suite 和 Lesson 文件为准，快照固定输入，`workspace.db` 记录绑定、装配指纹、进度、消耗、证据引用和范围。Lesson 修改后须重新确认。

EvaluationRun、SuiteRun 和 Exploration 各自保存 RunState。父运行分阶段预留，按子运行增量结算。并行时间只计一次，暂停冻结余额。中断后停止派发，限时回收。恢复时 Runtime 核对绑定指纹并重建作用域。业务模块取得租约，复核授权和冻结条件，只补缺口。条件变化时保留历史，另建计划或探索。查询和订阅不重放工作。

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
    codex/   claude-code/   dsh/   antigravity/
  environments/
    local/
  evaluators/
    standard/
  scorers/
    standard/
  improvers/
    harness2/   rules/
apps/cli/
```

`packages/` 放内部库。工作区 Skill 仍是改进对象。

`protocol/` 定义可移植契约。入口校验请求和结果，插件校验参数、对象和存储记录。Runtime 只引用通用错误和运行状态。Improvement 管改进预算，Evaluation 管独立评测范围。基线计划只存关联指纹，入口核对后附上改进计划。

核心插件从 `index.ts` 公开契约。`services/` 调用 `domain/` 规则和 `ports/` 窄接口。能力插件实现端口。跨插件只用公开契约，禁止导入实现或直读存储。

仅 Runtime 装配代码和插件的 `plugin.ts` 引用 Cordis。CLI 按插件声明选择内置实现。领域、协议和记录均独立于 Cordis。检查见[交付流程](workflow.md)。

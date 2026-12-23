# Wombat 架构

中文 | [English](architecture.en.md)

Wombat 在本地改进 Harness。[核心插件](../decisions/proposed/architecture/2026-12-13-core-plugins.md)定义领域契约，组合能力插件的实现。资产与写入见 [Workspace](../../plugins/workspace/README.zh-CN.md)。

## 核心模块和依赖方向

箭头指向公开服务。

```text
Improvement → Evaluation → Workspace
Improvement → Diagnosis → Workspace
Improvement → Workspace
```

| 核心插件 | 负责的决定 | 保存的记录 |
|---|---|---|
| Workspace | 生效资产、任务来源与写入授权 | Harness、HarnessAsset、Revision、Task、Case、Suite、Fixture、Lesson、Receipt |
| Diagnosis | 解释检查与获准的历史证据 | CheckResult、Finding、DiagnosisRun |
| Evaluation | 运行试跑，核验证据与可比性 | Plan、Trial、Assessment、Comparison、证据与进度 |
| Improvement | 组织尝试，核验授权、预算与结果，封存交付 | Exploration、Attempt、可选 Selection |

来源方核验引用。

## 按任务装配

[用户 CLI](../decisions/implemented/architecture/2026-12-22-cli-plugin.md) 与 [Native](../decisions/proposed/architecture/2026-12-23-native-execution.md) 独立，共用业务与报告。Skill 引导调用 `wombat-native`。业务插件声明操作，核验授权与答复。

Runtime 按声明限制影响。插件核验范围与证据引用。写回与撤销分别授权。

| 任务 | 核心插件 | 按需绑定 |
|---|---|---|
| 查看配置 | Workspace | Agent 插件、Storage |
| 静态检查与复查 | Workspace、Diagnosis | Agent 插件、Storage |
| 审阅、应用、撤销 | Workspace | 存储、锁、受控文件操作。入口按需取确切修订的独立对照证据，核对权限、累计差异或回执 |
| 状态与报告 | 记录所属插件 | Storage |
| 重评归档证据 | Evaluation | Storage、Scorer，按需绑定评阅 Agent |
| 触发验证、对照、回归 | Workspace、Evaluation | Evaluator、Scorer |
| 改进 | Workspace、Improvement，按需加 Evaluation | Rules 或 Harness² |

报告只读已提交结果。提案方看不到外部评分。

## Runtime 与插件

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.md) 用 Cordis 装配服务。Binding 固定插件、行为修订号和有效配置。

[插件包](../decisions/proposed/architecture/2026-12-19-plugin-packages.md)按职责、替换和依赖划分。优先复用现成工具库。

请求用 `ctx.use` 按依赖启停组件，Fiber 就绪后派发。子作用域共享服务，隔离会话、进程和副本。RunContext 传递取消、时限、进度和预算。

### 选择 Agent 和模型

Agent 声明可用性、模型、Harness、轨迹和会话能力。默认以执行方为目标。对照固定交互方式及版本、Agent、模型、强度与速度。改进可另选 Agent 和模型，或由当前对话提案、组合、复盘。

Runtime 定义 Session 和结构化调用，核验各角色的 AgentSelection，禁止静默替换。改进与评阅分别只读。Codex 前置内置规则，当前对话按摘要复用指令。任务与证据独立传递。

Agent 插件解析原生配置，Workspace 管理[资产及依赖](../decisions/proposed/architecture/2026-12-13-harness-assets.md)。修订固定改动与依赖，Evaluation 分记装配、加载和结果。

## 静态检查与规则修复

[Rules](../decisions/proposed/architecture/2026-12-14-rule-based-improvement.md) 请求唯一修法和候选复查。Evaluation 核验静态前提。

[Diagnosis](../decisions/proposed/architecture/2026-12-21-diagnosis-plugin.md)派发前核验 Workspace 的获准证据。[诊断 Agent](../decisions/proposed/architecture/2026-12-23-diagnosis-agents.md)共用提示与校验。Native 由新上下文子 Agent 复核，CLI 在预算内按调查复用只读线程。复核另存报告，重读历史须授权。

## 独立评测

[Evaluator](../decisions/proposed/architecture/2026-12-19-evaluation-boundaries.md) 规定采样、配对、评分、复核。Evaluation 核验约束、能力，冻结 [Plan](../decisions/proposed/architecture/2026-12-13-evaluation-model.md)。未知项单列。[Local](../decisions/proposed/architecture/2026-12-19-execution-environment.md) 发现获准工具，路径仅由 `WOMBAT_TOOLS` 覆盖。Codex 核验原生隔离，DSH 可委托环境执行命令。

共用[试跑组件](../decisions/proposed/architecture/2026-12-19-evaluation-trial-lifecycle.md)独占可写会话，原样提交任务一次，分传冻结组件与任务文件。Agent 管理工具循环。Codex 和 DSH 隔离角色与 Hook，用 Local 沙箱，按组件哈希回传完成证据。关闭后封存证据、释放副本。Skill 探测用原生发现与只读会话。

标准 Scorer 按需绑定确定性检查、内容评分和盲比版本。标准 Evaluator 归约用例内重复，等权汇总可比用例。Evaluation 按样本核验覆盖、差值和结论，保存 Assessment 或 Comparison。重评复用证据。缺口单列，质量、行为、效率分计。单次与批量共用进度、取消和检查点。

## 改进过程与方法

[Improvement](../decisions/proposed/architecture/2026-12-14-improvement-contract.md) 冻结目标、编辑范围、保留项、反馈、验证要求、预算和改进 Harness 标识与指纹。Attempt 关联改法、修订与证据。

Improver 组织尝试。Improvement 分记尝试与角色调用，核验归属、预算和验证条件。查询无需方法插件，可按角色汇总用量。

Harness² 按证据选用内置修复算子。

拟由当前 Agent 起草、子 Agent 复核，获准的 Agent CLI 隔离试跑。仅独立运行计预算。拟稿、提案共用修订核验。

[Harness²](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.md) 三种策略支持八类组件。未指定路径时，Workspace 只读发现，Harness² 建议范围，调用方确认后冻结。Improver 组装专业指令，试跑方不可见。

- **Suggest** 依据获准材料单方向提案（Propose），Workspace 登记修订。无需基线，行为未验证。
- **Quick** 隔离试跑（Probe）一份修订，对照基线，默认只做确定性检查。
- **Full** 从 K 份独立基线并行提出通用和领域改法。试跑后据差异、轨迹和产物合并、采用或保留（Compose），再独立试跑。顺序时继承上步组合与历史，并行时 K 位组合方共享 2K 份候选结果。

Improvement 按角色索引材料并去重，Runtime 按需读取。提案可用真实轨迹。升级时另建关联探索，复核提案输入与整份修订。Evaluation 核验可比性，只补缺口。

仅 Full 回选组合产物。多份时 Evaluation 按公开检查项请求 Scorer 盲比。Improvement 核验并封存 Selection，交付原件引用与来源。外部评分用原件。独立评测与获准反思不改变回选。写回另行审阅授权。

## 运行、存储与恢复

[本地存储插件](../decisions/proposed/architecture/2026-12-13-workspace-storage.md)按项目隔离，各模块定义存储端口。当前内容以 Case、Suite 和 Lesson 文件为准，快照固定输入，`workspace.db` 记录绑定、装配指纹、进度、消耗、证据引用和范围。Lesson 修改后须重新确认。

EvaluationRun、SuiteRun、Exploration 各存 RunState。父运行分阶段预留，按子运行增量结算。并行时间计一次，暂停冻结余额。中断停派，限时回收。恢复时 Runtime 核验绑定指纹、重建作用域。业务模块取得租约，复核授权和冻结条件，只补缺口。条件变化时保留历史，另建计划或探索。查询和订阅不重放。

跨模块先记操作标识和输入指纹。所属插件发布材料、提交记录并返回引用。调用方保存后推进检查点，按原标识恢复。

## 源码组织与依赖

Storage 管文件、事务与租约。

```text
packages/
  wombat/
  runtime/
  agent-support/
plugins/
```

[基础包](../decisions/implemented/architecture/2026-12-22-package-ownership.md)分宿主、运行机制和工具。

插件定义契约并校验记录，宿主校验请求与结果。Improvement 管改进预算，Evaluation 管独立评测范围。基线计划只存关联指纹，入口核验后附改进计划。

跨插件只用公开接口，禁止直读存储。

仅 Runtime 装配层和插件 `plugin.ts` 用 Cordis。各前端管命令和文案，Maintenance 核对安装归属。见[交付流程](workflow.md)。

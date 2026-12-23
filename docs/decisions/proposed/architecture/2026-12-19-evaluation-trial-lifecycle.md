# 决策记录：由 Evaluation 管理单次试跑

中文 | [English](2026-12-19-evaluation-trial-lifecycle.en.md)

Status: proposed

## 问题

[插件职责决策](2026-12-13-plugin-responsibilities.md)曾将 Executor 独立注册，便于分别替换 Agent 和隔离环境。现在 [Environment](2026-12-19-execution-environment.md) 已独立提供隔离能力。更换 Codex、DSH 或环境提供者都无须更换试跑流程。一次 Trial 却仍由 Evaluation 创建和核验，由 Executor 装配副本和采集证据。取消或恢复时，开发者要跨包追踪同一次执行。

## 方案

取消独立 Executor 插件。Evaluation 管理每次试跑从分配身份到提交记录的全过程。此决定只取代原有的独立注册、[包目录](2026-12-19-plugin-packages.md)和执行端口归属。保留[评测模型](2026-12-13-evaluation-model.md)的身份、授权、隔离与证据规则。CLI 执行方仍是用户选定的 Agent，执行、改进和评阅可分别选择 Agent 和模型。

Evaluation 控制试跑身份、授权和提交。按[评测边界](2026-12-19-evaluation-boundaries.md)，Scorer 另行判定。Improvement 通过 Evaluation 的公开服务请求试跑。下列会话与预算流程适用于任一入口获准的 Agent CLI 试跑。[Native 执行方决策](2026-12-23-native-execution.md)将宿主协作排除在该预算外。[Native 试跑](2026-12-23-native-trials.md)沿用相同的冻结与取证要求。

### CLI 任务试跑

1. Evaluation 按实验设计预检交互方式、Agent 和环境，在 Plan 中冻结条件。单任务、Suite 和 Probe 共用包内试跑组件。派发前核对授权、预留预算并分配 Trial 身份。内部 ExecutionSpec 只含任务、冻结输入与 Harness、执行绑定和待采集路径。
2. 试跑组件在子作用域内请求独立环境，核对指纹并装配快照。仅该组件可为试跑打开可写会话。Agent 使用受限的 SessionEnvironment。评分规则、参考答案、候选身份、提案理由和另一侧的记录均不可见。
3. 试跑组件原样提交一次冻结任务。Agent 管理原生交互，每轮返回 SessionTurn。试跑组件关闭会话，采集交付物、轨迹和用量，通过 Storage 封存证据。需要现场状态时，在释放前采集。Environment 负责释放实例，试跑组件通过子作用域确保每个实例只释放一次。准备中断时，提供者清理尚未交出的资源。
4. Evaluation 核对内部 ExecutionResult 的实际条件和证据，提交 Trial。失败或取消时保留可得材料并标明缺口。封存失败也要清理，不能认定通过。按计划另行判定，Probe 默认不调用模型评分。

### 按操作授予能力

Skill 探测由包内独立组件组织。它只取得原生发现和只读会话能力，使用隔离副本区分发现、显式调用、自然触发与误触发。查询和报告只读已提交记录。重评复用获准的证据并按冻结规则调用 Scorer，无须执行会话。证据缺失时报告未确认，禁止静默重跑。

实施时移除 `plugins/executors/`、`@wombat/executor-isolated`、独立注册和公开 Executor 端口。执行规格和结果留在 Evaluation 内部。应用宿主按操作装配组件，区分任务试跑、Skill 探测、确定性判定和模型评阅。保留 `--executor-agent`、`--executor-model` 等执行方选项，取消旧插件的依赖、装配和转发入口。

## 考虑过的方案

- **保留独立插件。** 可单独替换试跑编排，但当前只有 Evaluation 消费它。包内 Cordis 组件已能分别启停和限制依赖。选择包内组件后，更换整套编排需要修改 Evaluation。
- **移入 Runtime。** 可复用作用域，但会让 Runtime 依赖 Harness 快照、Trial 身份和证据规则。
- **由 Agent 管理试跑。** 原生调用更集中，但不同产品要重复实现快照校验、证据采集与恢复规则。

## 验收条件

1. 移除独立包后，分别替换 Agent 和环境提供者。确认单任务、Suite 和 Probe 共用试跑流程，执行方的模型设置不影响改进方。缺少必需能力时，在启动会话前报告缺口。
2. 仅装配原生发现和只读会话即可探测 Skill。移除试跑组件后仍可查询、生成报告和重评完整证据。检查只读组件无法请求可写会话。
3. 在 CLI 运行两个隔离试跑。分别在装配、会话和封存时中断一侧。核对可得证据、会话关闭、实例释放和预算结算，另一侧继续运行。
4. 评阅中断后沿用已提交的 Trial，只补未完成的评阅。确需再次执行时分配新 Trial，保留原记录。故障重试不增加计划样本数，重评不占执行名额。

# Wombat 架构

中文 | [English](architecture.en.md)

Wombat 通过任务对照持续改进工作区 Harness。本地 TypeScript 模块化单体遵循[核心插件决策](../decisions/proposed/architecture/2026-12-13-core-plugins.md)。资产与写入规则见 [Workspace](../../plugins/workspace/README.zh-CN.md)。

## 核心模块和依赖方向

箭头由调用方指向它需要的公开服务。

```text
Improvement → Inspection → Workspace
Improvement → Evaluation → Workspace
Improvement → Workspace
```

| 核心插件 | 负责的决定 | 保存的记录 |
|---|---|---|
| Workspace | 哪些资产生效，哪个修订获准写入或撤销 | Harness、HarnessAsset、Revision、Task、Case、Suite、Fixture、Lesson、Receipt |
| Inspection | 配置是否合理，哪些问题仍待核实 | InspectionResult、Finding |
| Evaluation | 任务完成得怎样，哪些结果可比，质量、行为和效率如何变化 | Plan、Trial、Assessment、Comparison，执行证据和运行进度 |
| Improvement | 下一批尝试什么，预算是否足够，保留哪个版本，何时停止 | Exploration、Proposal、Selection |

Workspace 通过 Host 按需读取用户选定的真实任务，Evaluation 管理受控试跑。两者各存执行记录。入口传引用，来源插件核验。重评保留原判定。

## 按任务装配

宿主 Agent 理解请求，[主 Skill](../../plugin/README.zh-CN.md) 通过 CLI 调用[公开操作](../decisions/proposed/architecture/2026-12-13-host-operations.md)。用户和脚本可直接调用 CLI。插件声明操作与影响，Runtime 绑定处理器。可信入口登记批准（Approval），业务模块逐次核验。写回与撤销各自另批。

| 任务 | 需要的核心插件 | 按需绑定的能力 |
|---|---|---|
| 查看配置 | Workspace | Host、Storage |
| 静态检查与复查 | Workspace、Inspection | Host、Inspector、Storage |
| 审阅、应用、撤销 | Workspace | 存储、锁和受控文件操作。入口按需取得 Improvement 的选择和 Evaluation 核验的依据。Workspace 核对累计差异授权或撤销回执 |
| 查询状态、生成报告 | 记录所属插件的读取服务 | Storage，生成报告另取 Renderer |
| 重评归档证据 | Evaluation | Storage、所选 Evaluator，按需绑定评阅宿主 |
| 验证触发、比较版本、运行回归集 | Workspace、Evaluation，按需加 Inspection | 新试跑用 Executor，判定用 Evaluator |
| 连续改进或 WorkBuddy 前后对照 | Workspace、Evaluation、Improvement，按需加 Inspection | Strategy、Proposer，获准后使用 Reflector |

报告只读已提交结果。外部基准在选择封存后独立评分，提案方看不到裁判结果。

## Runtime 与插件

[Runtime](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.md) 用 Cordis Core 注册插件、注入服务、管理作用域。Binding 记录端口选定的插件、行为修订号和有效配置。

[插件职责](../decisions/proposed/architecture/2026-12-13-plugin-responsibilities.md)按需划分。每个 Agent 产品注册一个 Host。Inspector 按规则组、Evaluator 按评测方式、Strategy 按探索策略注册。同一源码包可含多个插件。

Runtime 为每个请求创建 Cordis Context，用 `ctx.use` 注册组件。Cordis 按依赖激活与释放服务，所需 Fiber 就绪后才派发。嵌套调用复用服务，子作用域隔离会话、进程和副本。RunContext 传递取消、时限、进度与预算。

Runtime 定义 Session 和结构化调用。Host 实现会话。Cordis 为 Improvement 注入只读会话，为 Executor 注入执行会话。评阅另开只读会话。提案和反思可用当前对话。各角色独立选择宿主、模型和推理强度。

Host 还提供发现与轨迹读取。Workspace 按宿主规则解析[资产、范围和依赖](../decisions/proposed/architecture/2026-12-13-harness-assets.md)。资产可含文件或能力。修订固定改动及依赖前提。Evaluation 记录装配、加载和结果，保留资产定义。

## 静态检查

[Inspection](../decisions/proposed/architecture/2026-12-13-inspection.md) 用 Inspector 规则组检查 Workspace 提供的只读事实，保存覆盖、发现与建议。检查与复查不调用模型。Improvement 可引用发现。评测有静态前提时，调用方交付核验依据，Evaluation 核对后再试跑。

## 独立评测

[评测模型](../decisions/proposed/architecture/2026-12-13-evaluation-model.md)以任务质量为核心。Plan 固定任务、用例用途、重复次数、版本、变量和规则。每个 Trial 对应一份 ExecutionSpec。本地 Executor 隔离执行，从 SessionTurn 和交付物采集证据，封存后清理副本。Evaluation 核对 ExecutionResult 与封存证据，验证 Evaluator 返回的判定后写入 Assessment。

Comparison 对齐判定或直接盲比匿名交付物。按用例和重复编号配对，先汇总同一用例，再等权汇总同口径用例，单列覆盖缺口。结果（Outcome）衡量质量，行为（Behavior）解释过程，效率（Efficiency）衡量代价。重评和对照可复用已核验材料。单次和批量运行共用进度、取消和检查点管理，可独立于 Improvement 运行。

## 一轮改进

[一次探索（Exploration）](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.md)围绕一个目标，可以覆盖多个用例。Improvement 冻结改动范围、保留项、评测要求、可用经验、策略和预算。基线固定引用原版与评测证据，当前版本从原版开始。每轮只有三个节点。

1. **提案。** Strategy 根据历史和预算建议一批尝试。Improvement 校验范围并预留预算。Proposer 或当前会话提交提案（Proposal），说明假设、依据、改法及验证方法。Workspace 登记确切修订。
2. **执行。** Evaluation 在隔离副本中按宿主原生布局装配修订，用相同输入、模型、工具和权限执行任务，保存轨迹和交付物。
3. **评测。** Evaluation 先做确定性检查，按需独立评阅或盲比，分别判定加载、行为变化和交付质量，并给出可比资格。

定向验证可淘汰候选。完整验证后，Improvement 核对基线收益、必选项和保留项，再判断能否替换当前版本。轮末只提交一次选择（Selection）。借鉴思路记入提案，实际合并记为父修订。新组合下一轮独立验证。

选择只更新探索中的当前版本。Improvement 另行决定是否继续。最终选择封存后，获准的 Reflector 可起草经验，由 Workspace 保存，用户确认并核验适用性后才可复用。

## 运行、存储与恢复

[本地存储插件](../decisions/proposed/architecture/2026-12-13-workspace-storage.md)为每个项目提供独立存储，各模块定义自己的存储端口。Case、Suite 和 Lesson 文件定义当前内容，快照固定运行输入，`workspace.db` 记录绑定、装配指纹、进度、消耗、证据引用和授权。Lesson 修改后须重新确认。

EvaluationRun、SuiteRun 和 Exploration 各自保存 RunState。父运行按阶段预留额度，按子运行新增消耗结算。并行时间只计一次，暂停冻结余额。中断时停止派发，限时回收。恢复时 Runtime 核对绑定指纹并重建作用域。业务模块取得租约，复核授权和冻结条件，只补缺口。条件变化时保留历史，另建计划或探索。查询和订阅不重放工作。

跨模块调用先记操作标识和输入指纹。所属插件发布材料、提交记录并返回引用。调用方保存引用再推进检查点，中断后按原标识找回结果。

## 源码组织与依赖

`runtime/` 通过接口使用外部能力。Storage 实现本地文件访问、事务和租约。

```text
runtime/
protocol/
plugins/
  workspace/      inspection/   evaluation/    improvement/
  hosts/          inspectors/   storage/
  executors/      evaluators/   renderers/
  strategies/     proposers/    reflectors/
apps/
  cli/
plugin/skills/wombat/
benchmarks/workbuddy/
```

`protocol/` 定义可移植契约。入口校验完整的宿主请求与响应。插件只使用操作参数和具体对象的契约，读取存储时单独校验记录。Runtime 只引用通用错误和运行状态。Improvement 保存改进预算与验证范围。Evaluation 在基线计划中只保存关联指纹，由入口核对并附上改进计划。

核心插件通过 `index.ts` 公开接口。`services/` 调用 `domain/` 的规则并使用 `ports/` 定义的窄接口。能力插件实现端口。跨插件只用公开契约，禁止导入对方实现或直读其存储。

仅 Runtime 装配代码和各插件的 `plugin.ts` 可引用 Cordis。仅装配入口知道完整插件集合。领域模型、业务服务、公开协议和持久化记录都与 Cordis 无关。开发检查见[交付流程](workflow.md)。

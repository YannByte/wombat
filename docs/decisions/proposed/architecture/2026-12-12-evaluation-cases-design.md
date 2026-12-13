# 决策记录：轻量评测 Case 与回归集技术方案

中文 | [English](2026-12-12-evaluation-cases-design.en.md)

Status: proposed

## 问题

[轻量评测 Case 资产与回归集](../product/2026-12-12-evaluation-cases.md)确立了“少而精、从日常工作流沉淀、复用现有隔离评测内核”的产品方向。要在遵守[隐私规则](../../../reference/privacy.md)的前提下落地，需要明确五项技术设计：Case 与 Suite 的模块归属和存储模型、与现有 `evaluation_plan` / `skill_evaluate` 的复接方式、输入文件漂移（`stale`）判定与夹具策略、无工具角色起草隔离边界，以及跨模型升级与 Harness 精简的批量编排与中断恢复机制。

## 方案

### 模块归属与边界

按[核心插件决策](2026-12-13-core-plugins.md)，Workspace 管理 Case 与 Suite 定义、夹具、漂移检查和无工具起草。Evaluation 在计划中冻结资产版本，负责预算预览、SuiteRun 进度、租约、试跑判定与汇总，复用单次试跑的执行和评测服务。

通过 `harness` 提供 Case 和 Suite 操作及 `CaseResult`、`SuiteResult`。声明 `harness-evaluation-cases-v1`，为 `roleAttempt.role` 增加 `drafter`，将 `skill_evaluate.cases` 上限从 8 调整到 24。主 Skill 通过公开入口展示这些操作。

### 数据模型与工作区存取

按 [Storage 决策](2026-12-13-workspace-storage.md)，Case 和 Suite 各用独立 YAML 文件维护。`caseId` 取自文件内的 `id`，`revision` 由文件内容计算，`project` 由工作区确定。Evaluation 冻结本次运行使用的定义，在 `workspace.db` 记录运行进度。

- **单 Case 判别联合模型**（`EvaluationCase`，单工作区上限 64 条，活跃任务 Case 超过 15 条时附带精简提示）：
  - **公共字段**：`id`、`caseType`（`task` | `skill_trigger`）、`target`（受控指令/Skill 路径，或工作区级 `*`）、`title`、`tags`（≤ 8 个，如 `smoke`、`model-upgrade`）、`origin`（`manual` | `task` | `evaluation` | `skill_evaluation` | `correction` | `draft`）、`provenance`（有来源时保留确切的执行记录、评测或纠正引用）、`status`（`active` | `archived`）、`createdAt`、`updatedAt`。
  - **任务 Case（`caseType: 'task'`）**：包含 `prompt`（≤ 8192 字符）、`inputMode`（`workspace_ref` | `frozen_fixture`）、`inputs`（≤ 32 项 `{ path, sha256, executable, fixtureKey? }`）、`criteria`（推荐 1~3 条核心标准，技术上限沿用现有 `1~8` 条 `command` / `artifact` / `content` 校验）及可选 `blind`。
  - **Skill 触发 Case 集（`caseType: 'skill_trigger'`）**：`target` 必须为原生 `SKILL.md` 路径，包含可选上下文 `files`（≤ 32 项 `{ path, sha256 }`）与 `probes`（1~24 条 `{ id, prompt, kind: 'positive' | 'negative' | 'explicit', split: 'development' | 'holdout' }`）。
- **两种输入模式与微缩夹具**：
  - `workspace_ref`（默认）：只存项目相对路径与文件哈希，零冗余体积，适合跟踪当前项目演变。
  - `frozen_fixture`（显式选择）：将选定输入复制到工作区 `fixtures/<caseId>/`（单文件 ≤ 1 MB、单 Case ≤ 4 MB），适合在仓库重构后仍能对旧模型与新模型做严格同输入对照。
- **不破坏现有隐私边界的“跑完收藏”**：
  - 从真实任务收藏时，Workspace 保留选定的执行记录引用，分别提取任务、获准输入和独立验收标准。错误交付物只供分析，不能自动充当预期答案。用户纠正可以形成验收要求，纠正原文不自动进入被测输入。用户批准后保存可独立编辑的 Case。
  - 从已完成任务评测收藏时，`case_save` 的调用方用 `fromEvaluationId` 请求 Evaluation 核验来源，取得包含 `request.prompt`、`plan.inputs`、`plan.criteria` 与 `plan.blind` 的获准快照。按[核心插件服务契约](2026-12-13-core-plugins.md)，Workspace 从快照和来源引用创建 Case，不直接读取评测存储。用户无需重复输入。
  - 收藏 Skill 触发评测时，调用方传入 `fromSkillEvaluationId` 与 `probes` 原文。Evaluation 按来源记录逐条核对 `digest(prompt) === promptSha256`，核验通过后由调用方将获准材料交给 Workspace 保存。评测记录仍不保存 prompt 原文。

### 漂移检测（`stale`）与刷新机制

`stale` 为读取与计划时动态计算的运行态，不删除或覆盖历史 Case：

1. 在 `case_list`、`case_get` 与 `suite_plan` 时，对 `workspace_ref` 的 `inputs` 及 `skill_trigger` 的上下文 `files` 重新计算 `readRegularBytes` 哈希；同时检查 `target`（非新建场景）是否仍存在。
2. 任意依赖缺失、哈希变更或权限位变化时，返回 `health: 'stale'` 与具体 `stalePaths`。
3. `suite_run` 默认跳过 `stale` Case 并在结果中单列 `skipped: [{ caseId, reason: 'CASE_STALE', stalePaths }]`，绝不把项目重构导致的环境变化误报为 Harness `regressed`。
4. 用户确认变更仍适用后，调用 `case_refresh` 重算并锁定新哈希（生成新 `revision`），或转为 `frozen_fixture`。已冻结的计划保持不变。

### 协议动作与批量回归编排

所有操作均挂载在现有 `harness` 方法下，列表接口仅返回有界摘要（不含完整 `prompt`）以控制 Agent 上下文体积：

| 动作 | 阶段 | 关键输入与行为 |
|---|---|---|
| `case_save` / `case_update` / `case_refresh` / `case_archive` | Stage 1 | 维护工作区 `cases/`。可从选定真实任务、已完成评测、手工输入或草案收藏。Workspace 在入库前按与计划创建相同的规则校验路径与 `criterion`，并返回工作区目录定位信息。 |
| `case_list` / `case_get` | Stage 1 | 按 `target`、`tags`、`caseType`、`status` 过滤并返回实时 `health`（`ready` / `stale`）；`case_get` 按需读取单条完整定义。 |
| `case_export` | Stage 1 | 显式脱敏导出。运行路径与凭据扫描门禁（拒绝绝对宿主路径、密钥特征与未脱敏私密文本），仅在用户确认目标路径后写出可分享夹具。 |
| `case_draft` | Stage 2 | 只读调用无工具 `host.advise`（`role: 'drafter'`）：`from_correction` 基于 `source` 或失败试验起草任务 Case（严格排除 `source.path` 进入输入快照）；`from_skill` 读取目标与邻近 Skill 起草正/反/显式触发例与 `development`/`holdout` 分集。绝不自动落盘。 |
| `suite_plan` | Stage 1 | 零模型调用。冻结 Suite 定义、解析后的 Case 集合及其版本、获准输入、夹具与比较模式，检查宿主能力缺口（如 Claude Code 和 DSH 的试跑标记为 `ISOLATED_EXECUTION_UNAVAILABLE`）、`stale` 跳过项、预计会话数与超时预算，落盘不可变 `SuitePlan`。 |
| `suite_run` / `suite_resume` / `suite_status` | Stage 1 | 携带 `requestId` 幂等执行；按 Case 逐个复用现有 `evaluation_plan`/`evaluation_run` 与 `skill_evaluate`，每完成一条 Case 就在 `workspace.db` 提交检查点。 |

### 三种对比模式与恢复租约

- **`regression`（定向烟雾 / 基线摸底）**：按 `target` 或 `tags` 筛选 1~3 条烟雾 Case 或全量 Case，在固定 `(host, model)` 下单侧运行或对照单个候选。
- **`model_upgrade`（模型升级对比）**。固定工作区 Harness 和 Case 集合，分别用 `baselineModel` 与 `candidateModel` 试跑，保留逐项判定与证据。
- **`harness_pruning`（Harness 精简对比）**：锁定同一 `(host, model)` 与同一组 Case，将原版工作区文件与待测精简候选（`changeId + revision`）通过现有 `evaluation_plan(mode: 'compare')` 与 `skill_evaluate` 逐条对照，显式标出精简后保持通过、意外回退或触发率下降的 Case。

对照模式按[评测模型](2026-12-13-evaluation-model.md)冻结用例用途、重复次数和汇总规则。预算预览计入各版本待执行的重复和必要评阅。SuiteRun 按用例与重复编号关联子运行，分别展示逐项判定、用例变化和整体覆盖。跳过的 `stale` 用例仍列在计划清单中，缺少必需用例时报告缺口。单侧运行只报告实测结果。

- **进程租约与中断恢复。** SuiteRun 与 EvaluationRun 共用[存储租约](2026-12-13-workspace-storage.md)和[评测恢复规则](2026-12-13-evaluation-model.md)。进程退出后可及时接管。`suite_resume` 按子运行引用和重复编号核验已完成材料，只补未完成的步骤。达到会话或累计执行时间上限时保留部分结果并列出缺口。
- **审阅视图与分账汇总（Stage 3）**：`SuiteResult` 直接聚合底层各 `EvaluationTrial` 与 `roleAttempt` 上由宿主执行层原生采集的 Token 用量（分别输出任务执行 Token 变化与 Wombat 自身评阅编排开销，未上报时保留 `unavailable`，绝不由报告层推算），同时包含 `effectiveScope`、逐 Case 对比矩阵、分集（`development` / `holdout`）触发统计、跳过原因与子试验引用（`evaluationId` / `runId` / `trialId`），供工作区 `reports/` 下的[本地静态审阅页](2026-12-12-local-review-report.md)直接消费，无需额外后端服务。

## 考虑过的方案

- **新增独立 `engine/src/domains/cases/` 第五个领域**：需要跨领域重复导出 `safeFile`、`Criterion` 校验、`readEvaluation` 与 `advise` 端口，增加样板代码而无清晰的一致性隔离收益；放在 `domains/evaluation/` 内并由 `application/suites.ts` 编排更紧凑且完全符合 `scripts/check-module-boundaries.mjs` 约束。
- **为 `suite_run` 重写独立沙箱并发执行器**：会复制隔离配置、租约与事件解析逻辑并放大宿主限流与本机资源竞争风险；首版采用逐 Case 复用现有 `evaluation_run` / `skill_evaluate` + 单 Case 级 checkpoint，可靠性与可恢复性更高，后续需要时可在同一 `SuitePlan` 契约下加入有界并发度参数。
- **在触发评测记录中直接保存 prompt 原文以简化收藏**：违背[隐私规则](../../../reference/privacy.md)中触发评测报告不存原文的既有承诺；改为收藏时由调用方提供原文并校验 `promptSha256` 一致性，兼顾隐私与零伪造。

## 验收条件

1. `protocol/` 生成的 Schema、类型与校验器以及 `node scripts/check-module-boundaries.mjs` 全部通过；`skill_evaluate` 支持最多 24 条用例并分集汇总 `development` 与 `holdout`。
2. 单元测试与集成测试覆盖工作区 `cases/` 增删改查、从已完成 `evaluationId` 收藏、校验非法 `criterion`/越界路径、并发锁与损坏记录拒绝（不删原文件），并验证原始 prompt 不写入业务仓库或 Git。工作区隔离按[项目专属 Wombat 工作区](2026-12-12-wombat-workspace.md)验收。 用缺少明细的月报验证错误产物和纠正原文未混入执行输入，编辑 Case 不改变来源记录。
3. 漂移测试修改 `workspace_ref` 依赖文件后，`case_list` 与 `suite_plan` 准确标记 `stale` 及 `stalePaths`，`suite_run` 默认跳过而不报 `regressed`；执行 `case_refresh` 或使用 `frozen_fixture` 后可恢复正常执行。
4. 端到端集成测试用合成宿主验证 `suite_plan` 预算预览与能力缺口提前拦截、`model_upgrade` 与 `harness_pruning` 两种对比矩阵、以及 `SIGKILL` 中断后基于 PID 租约的 `suite_resume` 续跑。 验证跳过必需用例或中断部分重复时，已完成项仍可见，汇总不误报整体改善。
5. `case_draft` 测试验证无工具只读会话隔离、`source.path` 不泄露进输入文件清单，且起草动作在未调用 `case_save` 前不产生任何磁盘写入。

# 决策记录：本地静态审阅页生成与数据契约

中文 | [English](2026-12-12-local-review-report.en.md)

Status: proposed

## 问题

用户需要判断改了什么、是否改善、哪些任务退步，以及是否值得应用。终端文本和 JSON 很难同时展示多轮探索、任务交付物、Skill 触发和跨模型回归结果。[Storage 决策](2026-12-13-workspace-storage.md)确定审阅页存放在项目专属工作区的 `reports/`。本决策定义 [宿主与 CLI](2026-12-13-host-operations.md) 何时请求报告、如何读取已提交结果以及如何安全地离线展示。

## 方案

审阅只依赖读取接口。[模块决策](2026-12-13-module-boundaries.md)取代下文的文件分配，路径仅说明原方案。

采用**确定性单文件离线静态 HTML 审阅页**作为首版可视化形态：零模型调用、零常驻本地服务器、零外部 CDN/网络资源，由 TypeScript 从本机已落盘的评估、探索、触发、回归与变更记录直接渲染到目标项目 Wombat 专属工作区的 `reports/<reportId>.html`。

### 触发时机与模块归属

| 层级与目录 | 新增模块或入口 | 职责边界 |
|---|---|---|
| `protocol/` | `contracts/workspace.ts`、`contracts/schemas.ts` 及生成产物 | 为 `report render` 新增只读动作 `report_render` 与 `ReportResult`（返回 `reportId`、静态 HTML 绝对路径、覆盖记录引用与生成时间）。 |
| `engine/src/application/` | `report.ts`（视图模型组装与 `ReportRendererPort` 端口） | `report.ts` 按 `evaluationId`、`exploration` 基线、`skillEvaluationId`、`suiteRunId` 或 `changeId` 汇总只读 `ReviewReportModel`（直接消费由宿主执行层采集、经 `Evaluation`/`Suite` 汇总好的 `effectiveScope` 与 Token 用量，绝不自行推算），执行脱敏与大小裁剪，通过注入的 `ReportRendererPort` 获得 HTML 文本并以 `atomicWrite(..., 0o600)` 写入工作区 `reports/`；未注入渲染器时仅返回缺失能力或结构化摘要，`engine` 绝不反向依赖 `cli`。 |
| `cli/` | `src/report-html.ts`（实现 `ReportRendererPort`）与 `wombat view` | CLI 注入单文件 HTML 渲染器，内联 CSS、SVG 和最少的交互脚本。`wombat view` 与 `report render`共用渲染操作。可指定项目和结果，按需用 `--open` 打开。运行完成或需要审阅差异与对照时，结果附带 `reportPath`。 |

### 视图结构与真实数据边界

审阅页优先使用图形与通俗表达降低专业门槛，同时严格遵守现有 `@wombat/protocol` 契约与[隐私规则](../../../reference/privacy.md)，绝不虚构底层未采集字段：

- **顶部图形概览条**：用内联 SVG 环形进度图展示必选项通过比例，用对比条直接呈现由 `Evaluation`/`Suite` 预汇总的任务执行 Token 变化与单列 Wombat 评阅开销（未上报时标为 `unavailable`，报告层不自行估算），用哑铃条展示触发准确率变化，并显式标示本次 `effectiveScope`（`workspace` 或 `workspace+user` 及只读挂载出处）。
- **结果对照与技术抽屉（主从分栏 + 回退置顶）**：采用左侧用例清单（回退与需关注项默认置顶，支持按状态与 `stale` 筛选及 `J`/`K` 键盘切换）与右侧详情画布的 Master–Detail 布局；面向用户用“目标改进 / 保留能力”的改前→改后状态卡片并列呈现交付物摘要，支持点击评阅 `quote` 实时高亮定位右侧正文对应片段；原始命令、事件 ID、产物 `sha256` 等收纳在默认折叠的技术证据抽屉中，同时自适应亮／暗主题。
- **Skill 触发分组图（隐私守卫）**：以 SVG 分组柱状图分别展示 `development` 与 `holdout` 的基线/候选命中率与误触发率；明细仅展示 `case.id`、`promptSha256`、观察证据等级与结果，严禁反推或泄露未存盘的 prompt 原文。
- **多轮演进图与文件差异**：对 `ExplorationResult` 渲染可点击的修订路径 DAG（标明 `invariant`、`domain-specific`、`combined`、回退边与入选交付物的来源），联动展示对应 `ChangeResult` 的文件 Diff；对 `SuiteResult` 展示“旧模型 vs 新模型 / 原版 vs 精简版”对比矩阵与 `stale` 跳过标签。
- **盲评与降级可见性**：盲评区默认隐藏映射并支持本机一键揭盲，且将 `ANONYMITY_UNAVAILABLE`、`unconfirmed` 与各类能力缺口作为一等状态显式呈现；页底提供带精确 `changeId`、`revision`、`activationVersion` 与 `verification` 引用的可复制审阅命令。由可信入口重新核验批准。静态页不修改业务文件。

### 安全与输出约束

- **离线自包含与 XSS 防护**：所有来自仓库文件、Diff、产物摘录、Grader 理由与复盘文本的插值必须经过严格 HTML 转义与安全的 JSON 数据岛序列化；HTML 内声明严格的 `Content-Security-Policy`（禁止一切外部网络请求、`frame-ancestors 'none'`）。
- **有界体积**：单份静态报告限制在 2 MB 以内，超大产物正文与超长 Diff 按字节安全截断并标注截断提示与本地归档路径，防止浏览器卡顿。

## 考虑过的方案

- 本地 HTTP 服务可支持页内应用与重跑，但需要管理端口、来源校验和服务生命周期。单文件报告可以离线归档，用户回到宿主或 CLI 确认操作。
- **引入外部前端构建链或 CDN 图标/图表库（如 React / Tailwind CDN）**：违反离线可用、零外部网络请求和轻依赖约束；采用纯 TypeScript 字符串模板 + 内联语义化 CSS 与内联 SVG 即可零依赖交付图形化审阅页。

## 验收条件

1. 确定性测试验证 `report_render` 与 `wombat view` 无需调用模型、不启动网络监听，能够在工作区 `reports/` 生成 `0o600` 权限的自包含离线 HTML，且 HTML 中不包含外部 URL 引用与未转义脚本注入（用包含 `<script>`、`</script>` 的合成产物与 Diff 验证 XSS 防护）。
2. 数据映射测试覆盖 `EvaluationResult`、`SkillEvaluation`、`ExplorationResult`、`SuiteResult` 与 `ChangeResult`，验证 `ANONYMITY_UNAVAILABLE`、`unconfirmed`、`stale` 跳过项、以及 Skill 触发页不泄露 prompt 原文均准确渲染，复制命令包含精确的 `verification` 引用。
3. 验证 CLI 注入 `ReportRendererPort`，业务模块不反向依赖 CLI。需要审阅差异或对照时，宿主与 CLI 收到的结果均附带 `reportPath`。业务仓库无新增文件，复制命令不能直接授权写入。

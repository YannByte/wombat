# 决策记录：Wombat 领域 Agent 运行时与薄宿主插件架构

中文 | [English](2026-12-12-wombat-agent-runtime.en.md)

Status: rejected — 当前阶段优先接入宿主，暂不引入独立 Agent

以下保留原方案及其验收设想。[宿主协作与统一操作契约](../../proposed/architecture/2026-12-13-host-operations.md)取代本提案。薄 Skill、批准核验与长任务续接由新方案承接。独立对话循环、会话树、模型接入层和固定动作清单不列入当前交付。

## 问题

当前 Wombat 将多步改进流程写在主 Skill 文档（`plugin/skills/wombat/SKILL.md` 及 `references/*.md`）中，依赖宿主（Codex、Claude Code、DSH 等）的主对话模型临场解析并拼装多轮 CLI JSON 请求。随着任务评测、多轮探索、轻量 Case 回归集与跨模型对比逐步完善，这种“被动 Skill 编排”暴露出三个结构性瓶颈：多步流程遵循度高度受限于宿主主对话的上下文长度与模型波动；脱离日常任务对话独立治理工作区 Harness（如模型升级摸底或指令精简）缺少统一入口；每接入一个新宿主都要重复维护一套厚重的编排提示词。我们需要让 Wombat 本身具备领域 Agent 运行时，既能以独立命令行交互运行，又能通过极薄插件嵌入各宿主工作流，同时绝不放松现有 `engine/` 的确定性安全门禁。

## 方案

领域 Agent 是可选的对话与审批入口。按[核心插件决策](../../proposed/architecture/2026-12-13-core-plugins.md)，Runtime 负责服务装配，Improvement 负责探索。Evaluation 和 Improvement 均可脱离对话 Agent 运行。

在现有 `protocol/`、`engine/` 与[项目专属 Wombat 工作区](../../proposed/architecture/2026-12-12-wombat-workspace.md)之上，领域 Agent 运行时以有界循环处理用户请求。CLI 和宿主 Skill 共用会话与门禁。[Cordis 与宿主插件装配](../../proposed/architecture/2026-12-13-cordis-host-plugins.md)只负责服务装配，决策循环独立于框架。

### 分层架构与模块归属

下表路径仅说明原方案。新工作遵循核心插件边界。会话循环无需通用 Agent 框架。

| 层级与目录 | 新增或调整模块 | 职责边界 |
|---|---|---|
| `protocol/` | `contracts/workspace.ts`、`contracts/schemas.ts` 及生成产物 | 在现有 `harness` 方法下新增 `agent_step`、`agent_status`、`agent_sessions` 契约及 `AgentStepResult`（含 `status: 'completed' | 'awaiting_approval' | 'in_progress'`、回复文本、已执行只读步骤摘要、待确认门禁 `pendingGate`、长任务续跑令牌 `continueToken`、关联审阅页路径与会话标识）。 |
| `engine/src/application/` | `agent-loop.ts`、`agent-session.ts`、`agent-model.ts`、`harness.ts` | `agent-model.ts` 定义单接口 `AgentModelPort`（默认适配器复用宿主隔离 `host.advise()` 通道，预留未来直连多厂商 API 适配器）；`agent-session.ts` 通过会话存储端口读写树状会话节点和压缩摘要；`agent-loop.ts` 运行有界微循环并强制执行确定性门禁、错误熔断与长任务时间片推进。 |
| `cli/` | `src/commands/agent.ts` | 提供两个封装上述 `harness` 动作的 CLI 入口：独立交互模式 `wombat agent --project <path>`（基于 Node 原生 `readline/promises` 的轻量终端 REPL，在 `stderr` 输出逐 Case/试跑进度并提示打开工作区 `reports/` 审阅页）与单步无状态模式 `wombat agent step --session <id> --json`（支持 `--step-budget-ms` 与 `--continue`）。 |
| `plugin/` | `skills/wombat/SKILL.md`、`package.json` | 宿主主 Skill 瘦身为薄桥接壳：识别用户改进意图、采集当前工作区路径、宿主身份及选定纠偏摘录，转发给 `wombat agent step`，原样呈现返回的待确认卡片、Diff 与审阅页路径，收到用户确认后再推进下一步；声明能力 `harness-agent-runtime-v1`。 |

```mermaid
flowchart LR
    Repl["Standalone CLI: wombat agent"] --> Step["wombat agent step"]
    Thin["Embedded Host Thin Skill (Codex / Claude Code / DSH)"] --> Step
    Step --> Loop["application/agent-loop.ts"]
    Loop --> Model["AgentModelPort (default: host CLI advise)"]
    Loop --> Session["Session storage (workspace.db)"]
    Loop --> Kernel["Deterministic Kernel (check / change / evaluation / lesson / cases / suites)"]
    Kernel --> Reports["workspaces/.../reports/*.html"]
```

### 轻量循环与确定性门禁

Wombat Agent 的核心不是自由漫游的 Coding Agent，而是受封闭动作白名单和硬门禁约束的领域状态机，单次 `agent_step` 按以下有界微循环执行：

1. **装配轻量上下文与确定性压缩**：从对应项目的 Wombat 专属工作区装配输入并严格控制在 `AgentModelPort` 输入上限内（与 `roles.ts` 的 128 KB 预算对齐）。上下文采用三区预算策略：**固定钉选区（永不裁剪）**保留 `project`、`host`、`target`、活跃 `pendingGate`、当前关联的 `changeId`/`revision`/`evaluationId`/`suiteRunId` 指针及活跃 Case 与 `stale` 计数；**滑动窗口区**保留最近若干轮对话与已裁剪的只读结果摘要（绝不回灌完整 Diff 或原始日志）；当历史逼近预算上限时，将更早轮次折叠为一条结构化摘要节点追加至会话记录。
2. **结构化推理决策**：调用 `AgentModelPort`（默认复用当前选定宿主的本地隔离 CLI 通道，无需额外 API Key），要求返回严格符合契约的 JSON 决策：`{ reply, action?, approvalPrompt? }`。任何非法输出或越权动作均按 `roles.ts` 规则有界重试或安全降级为解释说明。
3. **自动推进、错误熔断与强制门禁分层（代码级硬约束，不依赖提示词自觉；通过 `@wombat/protocol` 联合类型穷举与构建期门禁覆盖检查自动覆盖全部 38 个业务动作，另有 3 个 `agent_*` 会话动作不进入自调用白名单，且遵循默认安全关闭原则——未列入自动放行表的任何动作一律强制走门禁或拒绝）**：
   - **零模型调用、无业务仓写入副作用的只读查询与本地草稿准备自动放行（19 个业务动作）**：纯只读检查、查询与离线报告渲染（`inspection.inspect`、`inspection.recheck`、`inspection.read`、`change_review`、`change_recheck`、`case_list`、`case_get`、`evaluation_status`、`exploration_status`、`suite_status`、`reflection_review`、`lesson_query`、`lesson_review`、`report_render`）及零模型调用、仅在本地私有目录建立待审草稿或冻结计划的动作（`propose`、`evaluation_plan`、`suite_plan`、`lesson_propose`、`lesson_holdout`）。仅在已获准的材料范围内自动执行。向模型发送摘要也要核对材料范围与目标服务，单次 `agent_step` 设硬上限 `maxAutoSteps = 6`（防止死循环并控制宿主 CLI 冷启动延迟，典型交互保持在 1~3 拍）。
   - **错误熔断与阻断即时停步**：自动循环设连续报错上限 `maxConsecutiveErrors = 2`，防止模型因反复填错参数（如 `INVALID_ARGUMENT`）浪费宿主 CLI 冷启动时间；遇到需人工拍板的阻断型错误（`CHANGE_CONFLICT`、`CASE_STALE`、`ISOLATION_UNCONFIRMED`、`TEXT_DELIVERY_ONLY`、`*_UNAVAILABLE`）立即终止后续自动试探，仅给模型 1 拍向用户解释原因并给出处理选项。
   - **模型外发、沙箱运行、业务仓写回与资产变更操作的批准要求（Gate，19 个业务动作）**：凡涉及向模型服务发送工作区/纠偏材料并消耗模型预算的动作（`case_draft`、`reflection`，虽不写业务文件，仍须明确批准材料范围与目标模型服务）、真实沙箱试跑（`skill_evaluate`、`evaluation_run`、`evaluation_resume`、`evaluation_rerun`、`exploration_run`、`suite_run`、`suite_resume`）、写入或撤销目标业务文件（`change_apply`、`change_undo`、`change_reselect`）以及使长期资产持久化、变更或导出（`case_save`、`case_update`、`case_refresh`、`case_archive`、`case_export`、`lesson_confirm`、`lesson_suspend`），均按[统一批准契约](../../proposed/architecture/2026-12-13-core-plugins.md)核验。已有计划批准覆盖的步骤直接继续。缺少对应批准时，Loop 暂停自动执行，把精确动作参数、材料范围、目标 Diff、预算预览及通过注入 `ReportRendererPort` 生成的[本地静态审阅页](../../proposed/architecture/2026-12-12-local-review-report.md)路径封装为 `pendingGate` 落盘并返回给调用方。
4. **显式批准与长任务分段推进。** 对待批操作，`approveGateId` 只定位当前 `pendingGate`。可信入口须核实用户决定、操作和内容指纹，登记 Approval 后才能执行。模型不能自批，单独提供标识无效。拒绝或修改时清除待批操作并继续规划。独立终端 REPL 在 `stderr` 输出逐项进度。单步模式在节点或轮末按 [Runtime 时限](../../proposed/architecture/2026-12-13-cordis-host-plugins.md)核对 `stepBudgetMs`。需要让出时保存检查点，业务运行暂停为 `paused`（`yielded`），入口返回 `in_progress`、进度和 `continueToken` 供薄插件续接。

续接令牌绑定会话、运行、计划或探索、检查点和装配指纹。续接时复核授权、已用与预留名额、剩余执行时间和已完成步骤。令牌不能代替批准、延长总预算或恢复已停止的运行。等待批准期间，已暂停的运行不计时。

### 树状 会话持久化与双入口复用

交互入口按 [Storage 决策](../../proposed/architecture/2026-12-13-workspace-storage.md)在 `workspace.db` 中追加树状会话节点。每个节点包含 `nodeId`、`parentId`、`timestamp`、`kind`、`payload` 和摘要指纹。

- **跨进程无缝恢复**：无论是独立终端中途退出，还是嵌入宿主时主对话被压缩（`/compact`）或重启，Wombat Agent 都能按 `sessionId` 从工作区数据库恢复完整进度与 `pendingGate`，不丢上下文。
- **支持安全回退分支**：在多轮探索或方案转向时，可从历史 `nodeId` 开出新分支，保留旧尝试记录而不污染当前决策链。
- **复用粗粒度动作降低冷启动成本**：鉴于默认复用宿主本地 CLI 通道存在每次 2~5 秒的进程启动开销，`AgentLoop` 仅暴露 `engine/` 的高层复合动作，绝不暴露逐行读写文件的细碎工具，确保每次用户交互控制在少量推理拍数内。

### `AgentModelPort` 的后续演进边界

`AgentModelPort` 仅约定结构化输入与受控 JSON 决策输出：首版默认零配置桥接当前宿主本地隔离 CLI（Codex RPC / Claude Code `--bare`），不增加额外密钥管理；后续需要亚秒级流式交互或脱离本地宿主 CLI 运行时，可在同一接口后按需接入独立直连 LLM Provider（例如 `pi-ai` 或轻量原生 HTTP 适配器），无需修改 `agent-loop.ts`、会话存储契约或宿主薄插件。

## 考虑过的方案

- **继续把编排逻辑堆在 `plugin/skills/wombat/references/*.md` 里靠宿主主模型执行**：实现成本最低，但多宿主行为漂移严重、主对话压缩后状态易断，且无法支持脱离宿主独立运行的命令行治理工作流。
- **直接复用完整 `pi-coding-agent` 作为内核**：该工具面向自由写代码，默认暴露 `read`/`write`/`edit`/`bash` 且刻意不设权限确认门禁，与 Wombat 必须经确定性门禁与用户确认才能写业务文件的安全约束冲突。
- **首版直接引入 `@mariozechner/pi-agent-core` 与 `pi-ai`**：虽然 `pi-agent-core` 本身精简且支持自定义 `streamFn`，但在首版采用“宿主本地 CLI 纯 JSON 通道 + 跨进程单步 Gate 暂停/恢复”模式下，既需要额外编写 `JSON → AssistantMessageEventStream` 伪流式胶水，又会提前引入 `@sinclair/typebox` 与多厂商 SDK 传递依赖；改为首版零依赖自研约 200~300 行轻量循环并借鉴其树状 会话与 `StreamFn` 抽象，后续按需扩展 `AgentModelPort` 更轻更稳。
- **首版通过 MCP Server 嵌入宿主**：跨 IDE 通用性强，但需要管理常驻/按需 MCP 进程配置与多宿主注册差异；先以“薄 Skill + `wombat agent step` CLI”落地可立即复用现有插件安装与能力校验链路，待稳定后再把同一 `agent_step` 内核暴露为可选 MCP Server。

## 验收条件

1. `wombat agent step --project <path> --host <host> --input <text> --json` 能在合成宿主下自动完成只读步骤（如 `inspection.inspect` → `suite_plan`），受 `maxAutoSteps` 约束不陷入死循环，并将对话节点持久化到工作区数据库。
2. 协议自动生成的门禁覆盖检查确认全部 38 个业务动作均有显式分级（漏配即构建失败），且 3 个 `agent_*` 会话动作不进入自调用白名单；当模型提议尚未获批的门禁动作（含 `case_draft`、`reflection` 等调用模型外发材料的动作，以及 `change_apply`、`suite_run`、`evaluation_run`、`case_save`、`lesson_confirm` 等）时，Loop 强制拦截并返回带 `gateId` 与参数指纹的 `pendingGate`，仅有匹配的 `approveGateId` 而无有效用户决定时绝不执行，过期或指纹不匹配的批准被拒绝。
3. 跨进程恢复与长任务分段测试验证：一次 `agent_step` 触发 `pendingGate` 退出后，新进程携带同一 `sessionId`、`approveGateId` 和可核验的用户决定 可精准执行原定动作并继续推进；批准长耗时 `suite_run` 时在 `stepBudgetMs` 边界返回 `in_progress` 与 `continueToken`，续接调用可从 checkpoint 无重复完成；拒绝门禁时清除待批态且不产生副作用。隔夜续接只用剩余执行时间，重复提交令牌不得再次派发。
4. 上下文压缩与熔断测试验证：长会话超过预算触发压缩后，钉选区关键指针与 `pendingGate` 保持完整且总输入不超 128 KB；连续 2 次动作报错或遇到 `CASE_STALE` / `CHANGE_CONFLICT` 时立即熔断停步，不再空耗自动步数。
5. 独立入口 `wombat agent --project <path>` 与 `plugin/skills/wombat/SKILL.md` 薄桥接模式均通过端到端集成测试。通过 `scripts/check-module-boundaries.mjs` 验证只有 Runtime 装配和插件注册入口可引用 Cordis，并验证会话循环可脱离框架运行。

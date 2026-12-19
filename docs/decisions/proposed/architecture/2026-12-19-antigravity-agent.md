# 决策记录：接入 Antigravity Agent 插件

中文 | [English](2026-12-19-antigravity-agent.en.md)

Status: proposed

## 问题

Wombat 目前只接入了 Codex、Claude Code 和 DSH。使用 Google Antigravity（`agy` CLI、App 与 IDE）的工作区包含独立的规则预算、定制目录、插件打包、Hook 与 MCP 契约，也有自己的历史会话日志与非交互执行方式。缺少原生插件时，Wombat 无法准确检查 Antigravity 工作区配置，也无法用 Antigravity 自身执行冻结试跑或只读评阅，更不能借用其他 Agent 的解析器或执行会话代替。

## 方案

### 包边界与能力范围

按[插件包边界](2026-12-19-plugin-packages.md)和[原生静态适配](2026-12-19-agent-static-checks.md)，在 `plugins/agents/antigravity/` 新增独立工作区包 `@wombat/agent-antigravity`，以 `AgentId = antigravity` 注册 Cordis 组件 `agent.antigravity`。协议契约中的 `agent` 枚举、`versions` 与 `configurationAgents` 上限同步扩展，仅在 CLI 受信装配入口注册该插件。共享工具库 `@wombat/agent-support`、Workspace、Rules 与 Evaluation 不引入任何 Antigravity 产品分支。

插件在同一个包内提供三类可独立使用的能力：原生静态适配（`static`）、历史任务来源（`source`）以及非交互会话（`version`、`models`、`sessions`、`readOnly`）。只做静态检查或导入指定轨迹时，无需安装 `agy`、登录账号或调用模型。终端环境中仅在检测到 Antigravity 明确会话环境变量（`ANTIGRAVITY_AGENT` 或 `ANTIGRAVITY_CONVERSATION_ID`）时将其识别为当前 Agent，其余场景由调用方显式指定 `--agent antigravity`。

### 原生静态检查与任务来源

依据 [Antigravity 定制与 CLI 文档](../../REFERENCES.md#antigravity-docs)，`@wombat/agent-antigravity` 在获准的只读文件视图内解释以下原生规则，不执行任何工作区脚本、Hook、MCP 或 CLI 命令：

1. **项目根与定制目录**：从 `cwd` 向上查找最近的 `.git` 根；在授权范围内未见 `.git` 且未达文件系统根时，以 `cwd` 作为发现起点并将外层项目根边界标为未确认。识别工作区定制根 `.agents/` 及兼容目录 `.agent/`、`_agents/`、`_agent/`。
2. **指令与规则（Rules）**：沿 `cwd` 到项目根发现 `GEMINI.md`、`AGENTS.md`、`.agents/rules/*.md`、`.agents/rules.json` 及工作区启用插件下的 `plugins/<name>/rules/*.md`。静态展开 `@` 规则引用并检测循环引用和越界路径，按规范路径去重，区分 `always_on` 与 `model_decision`。核算单文件 24,000 字节截断上限；对常驻规则 20,000 tokens 聚合预算按静态估算提示降级风险，临界区间标为未确认。
3. **Skills**：发现 `.agents/skills/<name>/SKILL.md` 及 `.agents/skills.json`（按字面量匹配规则解析 `entries`、`inherits`、`include_only`、`exclude` 与一层目录扫描）。校验 YAML frontmatter 必填的 `name` 与 `description`，无效候选不得遮蔽有效候选。按工作区层级优先于 `skills.json` 显式声明报告同名遮蔽；超出授权工作区范围的全局 `~/.gemini/config/` 与内置挂载标为未确认，不得越界读取。
4. **Plugins、Hooks 与 MCP**：校验 `plugins/<name>/plugin.json`（含 `.antigravity-plugin/plugin.json`、`.gemini-plugin/plugin.json`）与 `plugins.json`，要求原生插件的 `hooks.json` 位于插件根目录而非 `hooks/hooks.json`。校验 `hooks.json` 的合法事件（`SessionStart`、`PreToolUse`、`PostToolUse`、`PreInvocation`、`PostInvocation`、`Stop`）、工具事件的 `matcher` 与 `hooks` 分组、`type: "command"`、`timeout` 与脚本存在性，标明工作区 Hook 默认 fail-open 且实际触发未确认。校验 `mcp_config.json` 的 Stdio 与 Streamable HTTP（`url` 或 `serverUrl`），提示不支持旧 HTTP+SSE。
5. **TaskSource（只读轨迹导入）**：仅按用户显式提供的 `sourceRef` 只读解析 Antigravity 会话日志（`transcript.jsonl` 与 `transcript_full.jsonl`，覆盖 `antigravity/`、`antigravity-cli/` 与 `antigravity-ide/` 布局）。强制核验记录中的 `workspacePaths` 或 `cwd` 归属目标项目，剥离私有推理与凭据，缺失字段标为缺口。

### 非交互执行、隔离与只读角色

沿用 [Runtime SessionProvider](2026-12-13-cordis-host-plugins.md)、[执行环境](2026-12-19-execution-environment.md)和[Evaluation 试跑组件](2026-12-19-evaluation-trial-lifecycle.md)，通过原生 `agy` CLI 驱动隔离会话：

1. **计划阶段绑定**：分别探测可执行文件（显式可信路径或 PATH）、版本（`agy --version`）、认证状态（`agy login --status` 或受控 API 密钥）与模型列表（`agy models`）。仅接受 Antigravity 原生 `--effort`（`none|low|medium|high|xhigh|max`），拒绝 Codex `fast` 等不支持参数。记录可执行文件、版本、设置与隔离边界指纹，排除凭据与临时路径，打开会话前复核防漂移。模型不可用或参数不支持时直接失败，禁止静默降级或回退到其他 Agent。
2. **隔离与权限边界**：每个 Trial 使用干净工作区副本、独立 `HOME` 与临时目录，隔绝个人 `~/.gemini/config/`、全局插件、MCP 与历史会话。通过 `--settings <file>` 注入本次会话专用设置且不写回用户配置。**禁止使用 `--dangerously-skip-permissions`**（文档表明其可能绕过终端沙箱）。工作区试跑必须启用 `--sandbox` 与受限沙箱权限（如 `toolPermission: "proceed-in-sandbox"` 及仅限试跑副本的写边界），由 `SessionEnvironment` 管控副本、工具与进程清理，阻止任务工具访问模型凭据或未授权网络。模型认证优先通过受控 `GEMINI_API_KEY`（及可选受信网关 `GOOGLE_GEMINI_BASE_URL`）注入；使用本机账号缓存登录态时，须确认其不会混入个人 `~/.gemini/config/` 且不暴露给任务工具，无法核实隔离边界时拒绝启动。
3. **命令形态与角色分离**：参数数组启动单次非交互进程，不复用 `--continue` 或 `--conversation`。任务试跑（`workspace-write`）与只读角色（`readOnly`，用于提案、评阅与草稿）采用独立权限集合；只读角色额外启用 `--mode plan`、结构化 `--json-schema` 及 `permissions.deny` 禁止文件写入与命令执行。

```sh
agy -p --output-format stream-json --model <model> [--effort <level>] --sandbox --settings <isolated-settings.json>
```

### 证据与完成核验

消费 `stream-json` 标准输出（`init`、`step_update`、`result`）跟踪进度与 `conversation_id`，诊断信息留在标准错误。退出后按本次 `conversation_id` 定位独立目录中的原生 `transcript.jsonl` 补齐核验，禁止按时间猜测最近会话：

| 事实 | 核验方式 |
|---|---|
| 执行完成 | 要求退出码为零、起止 `conversation_id` 一致、`result` 终态为成功且原生日志终态一致；工具失败与命令退出码分开记录。 |
| 实际模型与用量 | 核对事件流与日志报告的实际模型和参数，与冻结绑定不符或缺失时不得作为有效对照；按步汇总 token 用量，缺失标为未知。 |
| Harness 加载 | 对照冻结快照核验实际注入上下文的规则与指令来源；若 `stream-json` 或 `transcript.jsonl` 未记录指令加载明细，一律标为未确认，不得以静态文件存在推断已加载。 |
| 执行轨迹 | 核对步骤序号、工具调用与结果、文件变更与最终回复，结合原生日志补齐截断内容，残余缺口标为不完整。 |

取消或超时后立即停止派发、限时终止子进程树并等待退出，保留部分证据并释放环境。查询、回放与重评不得重启 `agy`。

## 考虑过的方案

- **通过 `agy acp` 接入**：ACP stdio JSON-RPC 提供多轮与长会话控制，并暴露额外数据目录开关，但会引入新的常驻协议状态机，超出当前单次试跑与单轮调用模型的需求，可作为后续演进方向。
- **通过 `antigravity-sdk-python` 接入**：提供强类型 Python 事件流，但会为 Node.js CLI 引入 Python 3.10+ 运行时与跨语言进程桥，且绕开原生 `agy` CLI 的工作区定制加载层，难以验证真实 CLI 行为。
- **仅实现静态检查**：能降低首期工作量，但无法用 Antigravity 自身跑冻结对比试跑，也无法验证 Harness 修改在 Antigravity 下的实际效果。

## 验收条件

1. 在 `@wombat/agent-antigravity` 独立包内验证规则发现（`GEMINI.md`/`AGENTS.md`/`.agents/rules/`/`@` 规则引用循环检测与 24,000 字节上限）、Skills（`SKILL.md` 与 `skills.json` 优先级及无效候选不遮蔽）、Plugins/Hooks/MCP 校验与外层边界未确认路径；移除会话提供方后静态检查与 `TaskSource` 仍独立可用。
2. 用合成样本验证 `TaskSource` 的项目归属核验、私有推理过滤与缺口报告，拒绝跨项目日志导入。
3. 在独立包内用合成夹具验证缺失 `agy`、未登录、模型不可用、不支持参数、配置漂移、隔离不可确认（fail-closed）与拒绝 `--dangerously-skip-permissions`；不得静默回退到其他 Agent。
4. 用原生事件与 `transcript.jsonl` 夹具验证会话错配、序号缺口、指令加载未确认、命令失败、退出码为零但终态失败，以及只读角色禁用写操作与取消后无残留进程。
5. 经本机受控探针确认当前 `agy` 版本下 `agy models`、`agy -p --output-format stream-json`、独立 `HOME` 鉴权隔离边界与 `transcript.jsonl` 字段形态；经公开 CLI 验证 `antigravity` 静态检查与独立试跑绑定，并确认重评不触发新的 `agy` 执行。

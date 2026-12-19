# 决策记录：每个插件独立成包

中文 | [English](2026-12-19-plugin-packages.en.md)

Status: proposed

## 问题

Codex、Claude Code 和 DSH 各自注册 Cordis 组件，却共用 `@wombat/agents` 的依赖、编译入口和测试命令。包内相对导入可以绕过跨包检查。给 DSH 增加执行能力时，难以单独验证它有没有依赖 Codex 的实现。确定性检查、内容评分和盲评共用 `@wombat/evaluators`，也有同样的问题。

## 方案

本决策只取代[插件职责决策](2026-12-13-plugin-responsibilities.md)中允许多个插件共用源码包的约定。插件职责、端口归属、按操作装配和 [Cordis 生命周期](2026-12-13-cordis-host-plugins.md)保持不变。

### 包边界

每个核心插件和每个可独立替换的能力实现各占一个私有 pnpm 工作区包。包负责依赖、公开导出、编译和测试。Cordis 组件负责注册、注入与释放。一个插件可以注册多个组件。例如，Evaluation 的查询和执行组件可以分别启用，仍由同一个包维护。Harness² 的提案、试跑和组合是方法内部步骤。

新增插件前，说明消费方、最小端口、替换方式和移除后仍可用的操作。仅随所属实现变化的辅助函数留在包内。多个实现确实需要同一段通用代码时，可提取内部库（如 `packages/agent-support/` 下的 `@wombat/agent-support`，只放产品无关的安全解析、字节计数、启动器指纹、进程树清理和任务来源读取工具）。库不依赖 Cordis，不导入具体插件，不持有插件清单或管理生命周期。

### 目标目录和包名

路径相对 `plugins/`。花括号中的名称逐一对应。例如，`agents/dsh/` 对应 `@wombat/agent-dsh`。

| 目录 | 工作区包 |
|---|---|
| `{workspace,evaluation,improvement,storage}/` | `@wombat/{workspace,evaluation,improvement,storage}` |
| `agents/{codex,claude-code,dsh,antigravity}/` | `@wombat/agent-{codex,claude-code,dsh,antigravity}` |
| `environments/local/` | `@wombat/environment-local` |
| `evaluators/standard/` | `@wombat/evaluator-standard` |
| `solvers/native/` | `@wombat/solver-native` |
| `scorers/{deterministic,content,blind}/` | `@wombat/scorer-{deterministic,content,blind}` |
| `improvers/{harness2,rules}/` | `@wombat/improver-{harness2,rules}` |

分类目录只组织子目录，不放包清单、聚合导出或注册入口。`AGENTS.md` 最多放到一级目录（如 `plugins/AGENTS.md`），不在各核心插件、分类目录或插件包重复放置。每个插件有自己的 `package.json`、`tsconfig.json`、`src/index.ts`、`src/plugin.ts` 和 `tests/`。通过公开入口导出契约与注册组件。插件随 CLI 统一构建和发行，版本由根清单管理。

### 依赖与装配

Runtime 定义 Session 和调用生命周期。Workspace 定义资产事实与任务来源端口。Evaluation 定义 [Evaluator、Solver 和 Scorer 端口](2026-12-19-evaluation-methods.md)。[单次试跑](2026-12-19-evaluation-trial-lifecycle.md)由包内组件管理。Improvement 定义 Improver 端口。实现包只依赖所需的公开契约。核心插件之间沿用[现有依赖方向](2026-12-13-core-plugins.md)。同类实现不得互相导入，跨插件不得访问私有路径或存储。

只有 CLI 的受信装配入口知道完整的内置插件集合。它按操作选择实现，由 Runtime 通过 Cordis 注入。以 DSH 执行、Codex 提案为例，Evaluation 的试跑组件取得[执行环境](2026-12-19-execution-environment.md)并将已绑定的 DSH 会话交给 Native Solver。Improvement 只取得 Codex 的只读提案会话。两个适配器都无需了解对方。包名和目录不参与运行身份，绑定仍按所选插件、行为修订号和有效配置核验。

## 考虑过的方案

- 按类别共用包可以减少清单，但无法用包依赖约束同类实现之间的引用。独立包增加了工作区配置和测试入口的维护成本，换来可单独检查的依赖边界。
- 每个 Cordis 组件单独成包会拆散同一领域的读写服务。保留包内多个组件，仍可按操作独立启停。

## 验收条件

1. pnpm 工作区、构建、测试和模块边界检查按包清单识别所有插件。每个包可连同声明的依赖独立编译、检查类型和运行测试。删除原分类包及旧包名的转发入口。
2. 用反例验证边界检查能拒绝 DSH 导入 Codex、插件跨包深层导入，以及 Runtime 导入具体插件。允许实现导入消费方公开端口。
3. 从装配中移除一个 Agent，仍可使用其他 Agent 和查询历史结果。移除模型评阅插件后确定性检查仍可用。缺少必需实现时，在产生副作用前停止，禁止静默替换。
4. 验证同一插件的查询组件可单独启动。替换未选中的实现不改变运行指纹。构建统一 CLI，核对命令、公开标识与工作区资产路径保持不变。

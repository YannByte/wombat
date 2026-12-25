# 决策记录：插件包与组件边界

中文 | [English](2026-12-19-plugin-packages.en.md)

Status: proposed

[基础包决策](../../implemented/architecture/2026-12-22-package-ownership.md)明确宿主和 Runtime 的边界。

## 问题

Agent 适配器曾共用依赖和编译入口。包内相对导入会绕过跨包检查，难以独立核验 DSH 和 Codex 的依赖。反过来，把每个可单独启停的组件都拆成包会增加构建和装配成本。

## 方案

沿用[插件职责](2026-12-13-plugin-responsibilities.md)和 [Cordis 生命周期](2026-12-13-cordis-host-plugins.md)。[评测插件边界](2026-12-19-evaluation-boundaries.md)取代原来为 Solver 和三种内置评分分别建包的决定。各 Agent 产品仍独立成包。

### 包边界

接口规定调用方能做什么。Cordis 组件规定注入、启停和释放范围。插件包划定独立演进的业务和依赖边界，拥有公开导出、编译和测试入口。每个核心插件独立成包。能力插件按[拆分条件](2026-12-13-plugin-responsibilities.md)建包。一个包可注册多个组件，如 Evaluation 的查询和执行。Harness² 的提案、试跑和组合仍是方法内部步骤。

新增插件前，说明消费方、最小端口、替换方式和移除后仍可用的操作。仅随所属实现变化的辅助函数留在包内。多个实现确实需要同一段通用代码时，可提取内部库（如 `packages/agent-support/` 下的 `@wombat/agent-support`，只放产品无关的安全解析、字节计数、启动器指纹、进程树清理和任务来源读取工具）。库不依赖 Cordis，不导入具体插件，不持有插件清单或管理生命周期。

### 优先复用现成工具和库

通用能力先查标准库和仓库已有实现，再比较维护活跃的现成库或本机工具。用同一组代表性样例核对结果质量、错误与资源限制，比较许可证、目标平台、依赖体积、离线运行和隔离条件。满足要求时直接复用。自行实现前，在变更审阅中说明现成方案的具体缺口、验证依据和自研范围。只补必要的缺口。Wombat 自己管理授权、领域判断、证据和恢复。

新增、修改和审查代码时，同样检查范围内的存量实现。按输入、输出和失败行为查找重复逻辑，函数名和写法可能不同。已有成熟工具能满足要求时，替换手写实现并移除旧路径。相同业务规则由一个模块维护，各入口通过公开接口复用。宿主特有的差异留在适配器中。仅在输入和行为约束一致时才合并。

区分生产依赖和验证工具。生产代码直接使用选定实现，属性测试用独立预期核对结果。若安装依赖前必须执行的检查需要保留独立实现，说明运行限制，并用同一批有效输入和反例核对两种实现。

依赖放在使用它的包内。随产品分发的依赖锁定版本并更新许可声明。试跑与评阅所用的本机工具由[执行环境](2026-12-19-execution-environment.md)发现、核验和隔离，按绑定记录实际工具身份。禁止隐式安装、联网转换或扩大可读范围。一个库、一条命令或一种文件格式本身不构成插件边界。

例如，现有 macOS 评阅流程可在获准后用 `pdftotext` 为 PDF 输入生成文本。提供 PDF 不等于声明必需工具，也不代表已支持所有交付物。扩展到 Office 等格式时优先复用解析器，给它传入获准内容，保留原件与提取视图的对应关系。记录能核验的页码、工作表或单元格位置，标明截断和缺失。解析器不能判定验收通过。缺少必需工具时按计划预检规则阻断。可选转换失败时保留原件，指出证据缺口，相关结论保持未确认。

### 目标目录和包名

路径相对 `plugins/`。花括号中的名称逐一对应。例如，`agents/dsh/` 对应 `@wombat/agent-dsh`。

| 目录 | 工作区包 |
|---|---|
| `{workspace,diagnosis,evaluation,improvement,storage}/` | `@wombat/{workspace,diagnosis,evaluation,improvement,storage}` |
| [维护插件](2026-12-22-maintenance-plugin.md) `maintenance/` | `@wombat/maintenance` |
| `interfaces/cli/` | `@wombat/interface-cli` |
| `agents/{codex,claude-code,dsh,antigravity}/` | `@wombat/agent-{codex,claude-code,dsh,antigravity}` |
| `environments/local/` | `@wombat/environment-local` |
| `evaluators/standard/` | `@wombat/evaluator-standard` |
| `scorers/standard/` | `@wombat/scorer-standard` |
| `improvers/{harness2,rules}/` | `@wombat/improver-{harness2,rules}` |

分类目录只组织子目录，不放包清单、聚合导出或注册入口。`AGENTS.md` 最多放到一级目录（如 `plugins/AGENTS.md`），不在各核心插件、分类目录或插件包重复放置。每个插件有自己的 `package.json`、`tsconfig.json`、`src/index.ts`、`src/plugin.ts` 和 `tests/`。通过公开入口导出契约与注册组件。插件随 CLI 统一构建和发行，版本由根清单管理。

### 依赖与装配

Runtime 定义 Session 和调用生命周期。Workspace 定义资产事实与任务来源端口。Evaluation 定义 [Evaluator 和 Scorer 端口](2026-12-19-evaluation-methods.md)。[单次试跑](2026-12-19-evaluation-trial-lifecycle.md)由包内组件管理。Improvement 定义 Improver 端口。实现包只依赖所需的公开契约。[诊断插件](2026-12-21-diagnosis-plugin.md)扩展了[核心依赖](2026-12-13-core-plugins.md)。同类实现不得互相导入，跨插件不得访问私有路径或存储。

按 [CLI 插件决策](../../implemented/architecture/2026-12-22-cli-plugin.md)，只有应用宿主知道完整的内置插件集合。它按操作选择实现，由 Runtime 通过 Cordis 注入。以 DSH 执行、Codex 提案为例，Evaluation 的试跑组件取得[执行环境](2026-12-19-execution-environment.md)并通过绑定的 DSH 会话提交任务。Improvement 只取得 Codex 的只读提案会话。两个适配器都无需了解对方。包名和目录不参与运行身份，绑定仍按所选插件、行为修订号和有效配置核验。

## 考虑过的方案

- 按类别共用包可以减少清单，但无法用包依赖约束同类实现之间的引用。独立包增加了工作区配置和测试入口的维护成本，换来可单独检查的依赖边界。
- 每个 Cordis 组件单独成包会拆散同一领域的读写服务。保留包内多个组件，仍可按操作独立启停。
- 自写格式解析器便于定制，但需长期跟进格式变体、损坏文件和资源消耗。复用成熟实现仍需验证依赖、授权和结果质量。

## 验收条件

1. pnpm 工作区、构建、测试和模块边界检查按包清单识别所有插件。每个包可连同声明的依赖独立编译、检查类型和运行测试。删除原分类包及旧包名的转发入口。
2. 用反例验证边界检查能拒绝 DSH 导入 Codex、插件跨包深层导入，以及 Runtime 导入具体插件。允许实现导入消费方公开端口。
3. 从装配中移除一个 Agent，仍可使用其他 Agent 和查询历史结果。移除模型评阅组件后确定性检查仍可用。缺少必需实现时，在产生副作用前停止，禁止静默替换。
4. 验证同一插件的查询组件可单独启动。替换未选中的实现不改变运行指纹。构建统一 CLI，核对命令、公开标识与工作区资产路径保持不变。
5. 以获准的 PDF 输入验证转换和原件定位。用未授权、工具缺失、损坏、超限和取消样例核对是否调用工具、回收资源及保留缺口。对新增格式复用相同检查，另验格式特有的位置与内容。核对分发依赖的锁定版本与许可。
6. 复查受影响的调用方，确认它们共用同一条业务规则，旧实现及无用依赖已移除。用相同输入核对正常、歧义、失败和超限结果。对保留的自研逻辑核对具体缺口和回归测试。分发方式改变时，在干净安装中验证实际入口。

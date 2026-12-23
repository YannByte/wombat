# Wombat 术语库 / Wombat glossary

本页统一 Wombat 的中英文概念，供阅读产品说明、设计方案和审阅改动时查用。表中大写名称也用于目标架构。实际可用操作见 [CLI 指南](../guides/cli.md)，字段与枚举以[协议契约](../../scripts/operation-schemas.ts)为准。

Use this glossary when reading Wombat documentation, designing features, or reviewing changes. Capitalized names also describe the target architecture. Check the [CLI guide](../guides/cli.en.md) for available operations and the [protocol contracts](../../scripts/operation-schemas.ts) for fields and values.

[工作区与资产 / Assets](#assets) · [Harness 资产与范围 / Harness](#harness) · [检查与生效 / Checks](#checks) · [评测 / Evaluation](#evaluation) · [改进 / Improvement](#improvement) · [写回与经验 / Changes and lessons](#changes) · [插件与角色 / Plugins and roles](#plugins) · [用词约定 / Usage](#usage)

## 从一份月报开始 / Follow one monthly report

用户希望月报列出数据来源，同时保持总额正确。用同一份台账分别运行原版和候选版。两版总额都正确，只有候选版列出了来源。评测给出两项结论，来源有**改善**，总额得以**保留**。用户可以先查看差异，稍后再决定是否写入。

A user wants the monthly report to cite its sources and keep the total correct. Run the original and candidate with the same ledger. Both totals are correct, but only the candidate cites the sources. The citation criterion **improved** and the total was **preserved**. The user can review the diff before deciding whether to apply it.

| 关系 / Relationship | 月报示例 | Report example |
|---|---|---|
| Task → Case → Suite | 把本次月报任务保存为可重复的用例，加入财务回归集。 | Save the task as a repeatable case and include it in a finance suite. |
| Proposal → Revision → Trial | 提议补充引用规则，保存具体的 Skill 差异，用该修订试跑。 | Propose a citation rule, save the exact Skill change, and try that revision. |
| Trial → Assessment / Comparison | 试跑先交付证据。可逐项判定后对照，也可直接盲比交付物。 | A trial supplies evidence. Compare verdicts by criterion or compare deliverables blindly. |
| Selection → Delivery | 回选确定交付物。用户另行决定是否对照修订、审阅差异并授权写入。 | Selection determines which files to deliver. Users decide separately whether to compare revisions, review the diff and authorize a write. |
| Reflection → Lesson → Holdout | 提炼做法，确认经验，再用未参与改进的下月台账检验。 | Extract a practice, confirm the lesson, then test it on a new month's ledger. |

<a id="assets"></a>

## 工作区与资产 / Workspaces and assets

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| Wombat | Wombat | 改进工作区 Harness 的框架。核心插件按领域契约组合能力，用任务结果检验改动。 | A framework for improving a workspace’s Harness. Core plugins combine capabilities through domain contracts and use task outcomes to test changes. |
| 工作区 | workspace | Agent 完成任务的项目环境。工作目录影响哪些指令生效。 | Project environment where the Agent works. The working directory affects which instructions apply. |
| 项目专属 Wombat 工作区 | Wombat workspace | 与项目一一对应的本机私有目录，位于项目外。[工作区存储](../decisions/proposed/architecture/2026-12-13-workspace-storage.md)管理其中的文件和数据库。 | Private local directory outside a single project. [Workspace storage](../decisions/proposed/architecture/2026-12-13-workspace-storage.en.md) manages its files and database. |
| Agent | Agent | Wombat 接入的产品，如 Codex、Claude Code、DSH 或 Antigravity。用 `AgentId` 标识产品，同一产品可以承担不同角色。 | A product Wombat integrates with, such as Codex, Claude Code, DSH or Antigravity. `AgentId` identifies the product. One product can serve several roles. |
| Agent Harness | Agent Harness | 在特定工作区中引导、支持和约束目标 Agent 的资产集合，简称 Harness。 | The assets that guide, support and constrain the target Agent in a workspace. Use Harness as the short form. |
| 资产 | asset | 可以独立维护和复用的对象。运行引用资产的确定版本。 | An independently maintained, reusable object. A run references a specific version. |
| 任务 | task | 要完成的工作及其约束，如根据台账生成月报。 | Work to perform and its constraints, such as preparing a report from a ledger. |
| 真实任务 | real task | 用户在实际工作区中完成或尝试的任务。Workspace 仅处理用户选定的材料。 | Work attempted or completed in the real workspace. Workspace handles only selected materials. |
| 任务来源端口 | TaskSource | Agent 插件按获准的来源引用只读解析会话或片段，报告可观察范围和缺口。 | An Agent plugin port that reads a session or excerpt by authorized source reference and reports coverage and gaps. |
| 执行记录 | ExecutionRecord | 保存一次可观察执行的来源、上下文、材料引用和缺口。Workspace 管真实任务记录，Evaluation 管受控试跑记录。 | Captures provenance, context, material references, and gaps for one observed execution. Workspace owns real task records. Evaluation owns controlled trial records. |
| 用户纠正 | UserCorrection | 用户明确提出的期望、适用范围和原话出处。可形成验收要求，改进效果须另行验证。 | A user’s stated expectation, scope, and original source. It can define a criterion. Effectiveness requires separate verification. |
| 用例 | case | 可复跑的任务定义，包含输入引用、执行条件和验收项。 | A repeatable task definition with input references, conditions, and criteria. |
| 夹具 | fixture | 为重现用例准备的输入或环境，如一份小型合成台账。 | Inputs or setup for reproducing a case, such as a small synthetic ledger. |
| 回归集 | suite | 组织多份用例的定义。每次运行另记结果。 | A collection of cases. Each suite run has its own results. |
| 对象身份 | identity | 在所属工作区和对象类型内区分对象。内容相同的两次试跑仍有各自的身份。 | Distinguishes objects within a workspace and type. Two trials with identical outputs still have separate identities. |
| 对象引用 | reference / Ref | 用类型和标识定位记录。引用可演进的资产时还要指定版本，如 `CaseRef`。引用本身不授予权限。 | Locates a record by type and ID. A reference to an evolving asset, such as a `CaseRef`, also pins a version. A reference grants no permissions. |
| 资产文件 | asset file | Case、Suite 和 Lesson 当前定义的唯一来源。文件内的 `id` 标识资产，文件字节的 SHA-256 指纹标识内容版本。 | Sole source of the current definition of a Case, Suite, or Lesson. The file’s `id` identifies the asset. The SHA-256 digest of its bytes identifies the content version. |
| 快照 | snapshot | 在指定时点固定的内容和条件。运行和恢复使用该不可变版本，后续编辑只影响新计划。 | Immutable record of content and conditions at a specific time. Execution and recovery use that version. Later edits affect new plans. |
| 材料 | Material | 可读取的原始内容，如一份台账、执行轨迹或交付物。获准读取的范围取决于操作与角色。 | Readable source content such as a ledger, trace, or deliverable. Read access depends on the operation and role. |
| 文件材料引用 | ArtifactRef | 用材料标识、内容指纹和字节数引用已发布文件。所属模块核对归属、授权和完整性。 | Identifies a published file by ID, digest, and byte count. Its owner verifies ownership, authorization, and integrity. |
| 指纹 | fingerprint | 用来核对内容或条件是否变化的摘要。指纹相同只能说明被摘要的内容一致。 | A digest used to detect changes. A match covers only the material included in the digest. |
| 漂移 | drift | 当前输入、配置或依赖偏离已记录版本。用例标为 `stale` 时须先核对差异。 | Inputs, settings, or dependencies have changed since capture. Review the differences for a stale case. |

<a id="harness"></a>

## Harness 资产与范围 / Harness assets and scopes

Workspace 解析 Harness 中的资产并登记修订。Evaluation 核实实际加载、调用和任务结果。设计与验收见 [Harness 资产模型](../decisions/proposed/architecture/2026-12-13-harness-assets.md)。

Workspace resolves the assets in a Harness and records revisions. Evaluation verifies loading, invocation, and task outcomes. See the [Harness asset model](../decisions/proposed/architecture/2026-12-13-harness-assets.en.md) for the design and acceptance criteria.

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| Harness 资产 | HarnessAsset | Harness 中可独立识别的一项内容或能力。可关联多个文件，也可由 Agent 动态提供。“组件”是对其组成部分的泛称。 | An identifiable item or capability in a Harness. It can span files or come from an Agent at runtime. Component is a general descriptive term. |
| 行为职责 | behavioral responsibility | 分析资产如何影响上下文构建、工具接口、任务编排或运行控制。一项资产可承担多种职责。 | How an asset affects context construction, tool interfaces, orchestration, or runtime control. One asset can serve several purposes. |
| 来源 / 提供者 | source / provider | 来源说明资产从哪里来，提供者负责提供定义或能力。同名资产可来自不同提供者。 | Source identifies origin. A provider supplies the definition or capability. Different providers can supply the same name. |
| 适用范围 | asset scope | 一项资产声明适用的目标 Agent、工作区、目录或子 Agent。各项操作再按下列范围选择材料。 | The target Agents, workspaces, directories, or subagents an asset applies to. Each operation selects material using the scopes below. |
| 激活条件 | activation conditions | 规定用户、模型或 Agent 何时能使用资产，如常驻、按需、显式调用、事件触发或满足特定条件。 | Who can use an asset and when. A user, model, or Agent may activate it explicitly, on demand, on an event, or under a condition. Some assets stay active. |
| Agent 原生规则 | HarnessSurface | Agent 插件声明的布局、解析、校验和装配规则，带版本。编辑还需授权。 | Versioned rules an Agent plugin supplies for layout, resolution, validation, and installation. Edits also require authorization. |
| 文件树 | Tree | 按来源根和相对路径组织文件的技术结构，供快照、差异比较和装配使用。 | Files organized by source root and relative path for snapshots, diffs, and installation. |
| 发现范围 | discovery scope | 获准查找资产的位置和提供者。发现不完整时不能确认某项资产缺失。 | Permitted locations and providers. Incomplete discovery cannot establish absence. |
| 生效范围 | effective scope | `workspace` 仅选工作区，`workspace+user` 还选入指定用户材料。目标 Agent 的规则、目录、子 Agent 和信任条件决定预期适用性，实际加载另行取证。 | `workspace` selects the workspace alone. `workspace+user` adds selected user material. The target Agent’s rules, directory, subagent, and trust determine expected applicability. Loading needs separate evidence. |
| 编辑范围 | edit scope | 本轮获准提议修改或新增的确切文件集合。只读依赖不在其中。写回需单独授权。 | The exact set of files eligible for proposed edits or additions in this round. It excludes read-only dependencies. Writing requires separate authorization. |
| 指定范围 | explicit scope | 调用方在改进目标后直接列出项目相对文件路径。路径顺序不影响编辑范围。 | The caller lists project-relative file paths after the improvement goal. Order does not affect edit scope. |
| 自主发现 | automatic discovery | 未列路径时，Workspace 在发现范围内只读查找资产和依赖，Harness² 建议改动清单。调用方选定后才冻结编辑范围。 | When paths are omitted, Workspace reads assets and dependencies within the discovery scope. Harness² suggests files to change. Freeze the edit scope only after the caller selects the list. |
| 评测范围 | evaluation scope | 评测计划为各版本固定的装配材料、依赖、输入和执行条件。 | Material, dependencies, inputs, and execution conditions the plan fixes for each version. |

### 八类 Harness 资产 / Eight Harness asset types

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| 指令 | Instruction | 引导 Agent 工作的要求或提示词模板，可包含行为约束和工具指导。 | Requirements or prompt templates that guide the Agent. They can include guardrails and tool guidance. |
| 记忆 | Memory | 供执行 Agent 使用的持久事实。经验供改进方参考。 | Persistent facts for the executing Agent. Lessons guide future proposals. |
| Skill | Skill | Agent 可按任务选用的流程，通常以 `SKILL.md` 为入口。工作区 Skill 是可改进的资产，仓库开发 Skill 指导贡献者。 | A workflow an Agent can select for a task, usually through `SKILL.md`. Workspace Skills are assets to improve. Repository development Skills guide contributors. |
| 工具 | Tool | Agent 可调用的原生、扩展或 MCP 能力，属于 Harness 资产。解释器与运行库由执行环境提供。 | A native, extension or MCP capability the Agent can invoke. It is a Harness asset. The execution environment supplies interpreters and libraries. |
| Agent 定义 | Agent definition | 类型为 `Agent` 的 Harness 资产，描述产品内可委派的子 Agent 的角色、调用条件和执行上下文。 | A Harness asset of type `Agent` that defines a subagent’s role, delegation conditions and execution context within a product. |
| Hook | Hook | 绑定到特定事件的动作。配置存在、事件发生和动作成功需要分别核实。 | An action bound to an event. Configuration, event occurrence, and success need separate checks. |
| 扩展 | Extension | 为被测 Agent 提供 Skill、工具或其他能力的扩展包。Wombat 自身的服务通过 Cordis 插件接入。 | A package that supplies Skills, tools, or other capabilities to the Agent under evaluation. Wombat integrates its own services through Cordis plugins. |
| 配置 | Configuration | 决定 Agent 如何加载、启用或限制能力的设置。 | Settings that control how an Agent loads, enables, or limits capabilities. |

### 相关概念 / Related terms

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| Harness 组件 | Harness component | Harness² 描述改动作用的八种角色，包括系统提示、行为约束、记忆、工具指导、子 Agent、Skill、脚本和 Hook。一份资产可承担多种角色，资产类型由 Workspace 管理。 | Harness² describes changes through eight roles. These are system prompt, guardrails, memory, tool guidance, subagent, Skill, script and Hook. One asset can serve several roles. Workspace manages asset types. |
| 系统提示 | system prompt | 给执行方的常驻任务说明，可与行为约束和工具指导共用一份指令文件。 | Standing task instructions for the executing Agent. They can share an instruction file with guardrails and tool guidance. |
| 行为约束 | guardrail | 告知 Agent 应遵守的边界，如交付前必须校验总额。 | A limit or obligation for the Agent, such as checking totals before delivery. |
| 工具指导 | tool guidance | 说明何时选用工具、如何调用和核对结果。 | Instructions for selecting a tool, invoking it, and checking results. |
| 脚本 | script | 随资产维护的可执行文件。独立暴露为可调用能力时按工具识别。 | An executable file maintained with an asset. Classify it as a tool when exposed for independent invocation. |
| 子 Agent | subagent | 接受委派，在独立上下文执行子任务并返回结果的 Agent。 | An Agent that performs delegated work in a separate context and returns a result. |
| 权限 | permission | Agent 对操作的授权或限制。指令要求某个动作不代表允许执行。 | Agent authorization or restriction for an action. An instruction alone grants no permission. |
| 授权范围 | authorization scope | 允许操作的对象、材料、角色、服务、权限和预算边界。子运行不能扩大范围。 | The permitted subjects, materials, roles, services, permissions, and budget for an operation. Child runs cannot expand it. |
| 执行策略 | execution policy | 可信默认值或配置对操作、材料、服务和预算施加的限制。工作区数据不能扩大权限。 | Trusted defaults or configuration that limit operations, materials, services and budgets. Workspace data cannot extend permissions. |
| 用户批准 | user approval | 调用方按需取得的用户决定。新设计不在 Wombat 内排队审批。 | A user decision obtained by the caller when needed. The new design has no approval queue in Wombat. |

### 资产关系 / Asset relationships

| 中文 | English | 方向和示例 | Direction and example |
|---|---|---|---|
| 包含 | `contains` | 整体 → 随附资源，如 Skill 包含模板。 | Whole → bundled resource, such as a Skill and its template. |
| 提供 | `provides` | 提供者 → 提供的能力，如扩展提供工具。 | Provider → supplied capability, such as an extension providing a tool. |
| 引用 | `references` | 来源 → 提及的对象，如指令提到 Skill。 | Source → named item, such as an instruction naming a Skill. |
| 依赖 | `requires` | 使用方 → 必需条件，如 Skill 需要校验脚本。 | Consumer → prerequisite, such as a Skill requiring a validation script. |
| 触发关系 | `triggers` | 事件处理入口 → 配置的动作，如 Hook 指向脚本。实际调用另行核实。 | Event handler → configured action, such as a Hook targeting a script. Invocation needs separate evidence. |
| 覆盖 | `overrides` | 优先项 → 被替代项。合并时保留双方贡献。 | Higher priority item → displaced item. A merge retains contributions from both. |

<a id="checks"></a>

## 检查与生效 / Checks and actual behavior

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| Harness 诊断 | Harness diagnosis | 结合当前静态检查与获准的工作区历史，找出值得优先验证的问题。一次诊断固定范围、规则和证据。 | Combines current static checks with authorized workspace history to identify problems worth testing first. Each diagnosis fixes its scope, rules and evidence. |
| 诊断问题 | diagnostic issue (Issue) | 同一运行中按引用展示发现和诊断的查询视图。 | A query view of findings and diagnoses referenced within one run. |
| 静态检查 | static check | Diagnosis 依据 Workspace 的版本化事实检查当前 Harness 或隔离修订。无需模型或探索，不能证明实际触发或任务效果。 | Diagnosis checks the current Harness or an isolated revision using versioned Workspace facts. This requires no model or exploration and cannot establish activation or task outcomes. |
| 规则驱动改进 | Rules | 通过 Improvement 请求唯一修法和复查。Diagnosis 保存检查证据。 | Requests unique repairs and rechecks through Improvement. Diagnosis retains the check evidence. |
| 检查规则 | Rule | 定义适用条件、所需事实和确定性判定。以规则标识和修订号引用。 | Defines applicability, required facts, and a deterministic check. Refer to it by rule ID and revision. |
| 检查发现 | Finding | 一条规则对一个对象的判定，含位置、证据和可选建议。`FindingRef` 定位原结果中的发现。 | One rule's verdict for one subject, with location, evidence, and optional advice. `FindingRef` locates it in the original result. |
| 检查结果 | CheckResult | 一次检查的完整记录，含目标版本、范围、规则版本、事实指纹、覆盖情况和发现。读取原记录用 `CheckResultRef`，复查生成新记录。 | A record of the target version, scope, rule revisions, fact fingerprints, coverage, and findings. Use `CheckResultRef` to read it. Recheck creates a new record. |
| 静态发现 / 原生发现 | static discovery / native discovery | 静态发现依据文件布局识别资源。原生发现需要产品记录证明 Agent 找到了资源。 | Static discovery identifies resources by layout. Native discovery requires evidence from the product that the Agent found the resource. |
| 可用性 | availability | 给定调用者在当前条件下能否使用资产。仅用户可用的 Skill 不要求模型自动触发。 | Whether a caller can use an asset under current conditions. A user-only Skill need not activate automatically. |
| 加载 | loading | 运行证据表明 Agent 读入了哪些内容。区分完整加载、部分加载、未加载和证据不足。 | Runtime evidence of what the Agent read. Distinguish complete loading, partial loading, no loading, and insufficient evidence. |
| 触发 / 误触发 | activation / false activation | 请求使 Agent 选用某项 Skill。对本应排除的请求也选用它，属于误触发。 | A request causes the Agent to select a Skill. Selection for a request that should be excluded is a false activation. |
| 行为验证 | behavior verification | 用 Agent 观察或执行记录核实预期动作是否发生。 | Uses Agent observations or execution records to check whether the expected action occurred. |
| 效果评测 | outcome evaluation | 根据验收项判断交付质量，对照基线衡量变化。 | Assesses deliverable quality against criteria and measures change from a baseline. |

写入 Skill 文件只能证明文件改变。要声称 Agent 选用了它，需要触发证据。要声称月报质量提高，还要核对实际交付物。

A file write proves a file change. A claim that the Agent used a Skill needs activation evidence. A claim of better report quality also needs evidence from the deliverable.

<a id="evaluation"></a>

## 诊断领域提案 / Proposed diagnosis model

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| 诊断运行 | DiagnosisRun | 一次诊断请求的固定范围、规则、覆盖和排序结果。诊断标识指向这次运行。 | The fixed scope, rules, coverage and ranked results of a request. The diagnosis ID identifies this run. |
| 诊断应用服务 | DiagnosisService | 固定运行范围和结果，组织分析与交接。 | Fixes run scope and results. Coordinates analysis and handoffs. |
| 轨迹建模 | trace modeling | 从获准事件和版本证据还原可追溯的步骤、关系和实现锚点。 | Reconstructs traceable steps, links and implementation anchors from authorized events and version evidence. |
| 行为信号 | BehaviorSignal | 诊断记录中的值，描述一次执行中有证据的偏差。 | A value in a diagnosis describing a supported deviation in one execution. |
| 诊断器 | Diagnoser | 从获准证据提出待核验解释的内部接口。 | An internal interface that proposes explanations for verification from authorized evidence. |
| 诊断记录 | Diagnosis | 一次执行中的一个现象、证据和可选归因。 | One observation in an execution with evidence and optional attribution. |
| Harness 缺陷 | Flaw | 一次运行中按共同根因归并的诊断记录及依据。 | A group of diagnoses and their evidence for a common root cause within one run. |
| 感知 Harness 的轨迹中间表示 | Harness-aware Trace Intermediate Representation (HTIR) | 从执行记录与资产证据派生的诊断视图。 | A diagnostic view derived from execution records and asset evidence. |
| 执行轨迹 | ExecutionTrace | 对一次执行构建的只读 HTIR 视图，固定输入范围及版本。 | A read-only HTIR view of one execution with fixed input scope and versions. |
| 执行效果 | TraceEffect | 一次动作对指定目标产生的可观察交互或变化，保留版本和依据。 | An observable interaction or change for one action and target, with versions and evidence. |
| 轨迹覆盖 | TraceCoverage | 按证据维度和范围描述可观察内容和缺口，限制下游判断。 | Describes observations and gaps by evidence dimension and scope to bound downstream judgments. |
| 执行步骤 | TraceStep | 由相关事件还原的执行单元，可包含多个工具调用及其结果。 | An execution unit reconstructed from events. It can include several tool calls and their outcomes. |
| 步骤关系 | TraceLink | 记录两步的顺序或依赖及其依据。 | Records the order or dependency between two steps and the evidence for it. |
| 实现锚点 | ImplementationAnchor | 将步骤或步骤关系关联到资产版本、位置及其作用。 | Links a step or relation to an asset version, location and role. |
| 责任类别 | Responsibility | 按 ETCLOVG 标记执行环境、工具接口、上下文、生命周期、可观测性、验证和治理。职责独立于资产类型和来源层级。 | ETCLOVG identifies execution, tooling, context, lifecycle, observability, verification and governance independently of asset type and source layer. |

## 评测与证据 / Evaluation and evidence

[评测模型](../decisions/proposed/architecture/2026-12-13-evaluation-model.md)区分计划、执行事实、单次评测结果和版本间的对照。直接盲比可以使用试跑的交付物，无需预先评分。

The [evaluation model](../decisions/proposed/architecture/2026-12-13-evaluation-model.en.md) separates the plan, execution facts, assessment of one trial, and comparison across versions. Blind comparison can use deliverables directly without prior scores.

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| 评测框架 | Evaluation | 管理[评测过程](../decisions/proposed/architecture/2026-12-19-evaluation-methods.md)的核心插件。核验并冻结计划，调度执行与评分，核对证据和可比性，保存结果。 | The core plugin that manages [evaluation](../decisions/proposed/architecture/2026-12-19-evaluation-methods.en.md). It checks and freezes plans, dispatches execution and scoring, verifies evidence and comparability, and stores results. |
| 评测方法插件 | Evaluator | 实现评测策略。设计实验，规定采样、配对、评分和复核条件，根据核验后的结果计算指标并建议结论。 | Implements the evaluation strategy. Designs experiments, specifies sampling, pairing, scoring and review conditions, computes metrics from verified results and proposes conclusions. |
| 交互方式 | interaction procedure | 试跑组件如何向绑定的 Agent 会话提交任务。方式、行为修订号与有效设置一起构成执行条件。 | How the trial runner submits a task through the bound Agent session. The procedure, behavior revision and effective settings are execution conditions. |
| 评分器 | Scorer | 只读获准证据，给出逐项判定或匿名偏好，附理由与证据位置。分数可选。标准包按需注册确定性检查、内容评分和盲比组件。 | Reads authorized evidence and returns verdicts or blind preferences with reasons and locations. Scores are optional. The standard package registers deterministic checks, content grading and blind comparison on demand. |
| 评测计划 | Plan | 冻结任务输入、被测版本、含交互方式的执行条件、用例用途、重复次数和判定与汇总规则。对照时指定允许变化的因素。 | Fixes inputs, versions, execution conditions including the interaction procedure, case purposes, repetitions, assessment and aggregation rules, and permitted variables for comparison. |
| 试跑记录 | Trial | 一个版本的一次实际执行，可含多轮交互。保留状态、轨迹、交付物与消耗。相同修订再次执行产生新记录。 | One actual execution of a version, possibly over several turns. Records status, trace, deliverables and usage. Executing the same revision again creates a distinct record. |
| 评测结果 | Assessment | 在一套规则下对一次试跑的逐项判定和证据。一次试跑可有多份评测结果。 | Verdicts and evidence for one trial under a set of rules. One trial can have multiple assessments. |
| 对照结果 | Comparison | 对齐评测结果或直接盲比。保留逐项证据、用例结论、整体变化和覆盖缺口。 | Aligns assessments or compares deliverables blindly. Retains criterion evidence, case conclusions, overall changes, and gaps in coverage. |
| 结果 | Outcome | 任务实际达成的效果，如交付物金额正确且原始文件完好。 | What the task achieved, such as correct totals and intact source files. |
| 行为 | Behavior | 执行过程中的动作，如加载指令、调用工具。预先要求的步骤可作为验收条件。 | Actions during execution, such as loading instructions or invoking tools. Explicitly required steps can determine acceptance. |
| 效率 | Efficiency | 完成任务所用的资源，如 Token、时间和工具调用次数。 | Resources used to complete the task, such as tokens, time, and tool calls. |

### 运行和判定 / Runs and verdicts

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| 试跑规格 | trial specification | 一次待执行试跑的条件。规格描述意图，试跑记录事实。 | Conditions for one planned execution. A specification states intent. A trial records what happened. |
| 评测运行 | evaluation run | 一次计划运行，管理进度、取消与恢复。恢复保留运行身份，重跑创建新运行。 | One run of a plan, with progress, cancellation, and recovery. Resume keeps the run identity. A rerun starts a new run. |
| 回归集运行 | suite run | 一批已选用例的运行，按用例记录检查点和汇总结果。 | A batch of selected cases with per-case checkpoints and aggregate results. |
| 用例用途 | case purpose | 本次计划指定改善（`improve`）、保留（`preserve`）或观察（`observe`）。仅观察的用例不参与筛选。 | The plan marks a case for improvement (`improve`), preservation (`preserve`), or observation (`observe`). Observation cases do not affect selection. |
| 定向验证 / 完整验证 | targeted verification / full verification | 前者检查预定子集，后者核对全部要求。 | The first checks a planned subset. The second covers all requirements. |
| 独立评测 | standalone evaluation | 用户单独发起的检查、对照、重评或回归。结果不改变已封存的回选。 | A separate request to check, compare, reassess or run a suite. Results leave a sealed selection intact. |
| 重评 | reassessment | 按指定规则重新判断已核验的试跑，生成独立的评测结果，保留原判定。 | Assesses a verified trial again under specified rules. Creates a separate assessment and preserves previous verdicts. |
| 重复 / 重试 | repetition / retry | 重复是计划内的独立样本。重试补做发生故障的步骤，仍属于同一份样本。 | A repetition is a planned independent sample. A retry repeats a failed step for the same sample. |
| 有效配对 | valid pair | 同一用例版本与重复编号下，双方条件可比、所需证据齐全的一对结果。 | Two results for the same case version and repetition number with comparable conditions and sufficient evidence. |
| 通过率 | pass rate | 对照时分别统计两侧在有效配对中通过的比例，同时报告有效配对数和计划配对数。 | For each side, the fraction that passed among valid pairs. Report valid and planned pair counts alongside it. |
| 基线 | baseline | 对照中选作参照的版本和结果。复用前核验条件和证据。 | The version and result chosen as a reference in a comparison. Verify conditions and evidence before reuse. |
| 隔离副本 | isolated copy | 为一次试跑准备的独立环境，只装入获准材料。在副本中装配候选，真实工作区保持原样。 | A separate environment for one trial. It contains authorized materials and keeps candidate edits away from the real workspace. |
| 轨迹 | trace | 按顺序记录的执行事件、命令和工具结果，说明过程。 | Ordered events, commands, and tool results that show what happened. |
| 产物 / 交付物 | artifact / deliverable | 产物是运行产生的材料。交付物是任务要求交给用户的结果，如最终月报。 | An artifact is an output of a run. A deliverable is the result requested by the user, such as the final report. |
| 证据 | evidence | 可定位、可核验且支持特定结论的材料，如报告中的金额单元格或一次加载事件。 | Verifiable material tied to a claim, such as a total cell or a load event. |
| 证据引用 | EvidenceRef | 固定来源版本，可进一步定位事件、单元格或验收项。来源插件核验依据，引用本身不授予访问权限。 | Pins a source version and can locate an event, cell, or criterion within it. The source plugin verifies the evidence. The reference grants no access. |
| 验收项 | criterion | 一条可核验的预期，说明验证方法、必要证据、用途及是否必选。 | A testable expectation with a method, required evidence, purpose, and mandatory status. |
| 单项判定 | verdict | 逐项给出通过（`passed`）、失败（`failed`）、未确认（`unconfirmed`）或不适用（`not_applicable`），附依据和来源。 | Records a pass, failure, unconfirmed result, or inapplicability for one criterion, with evidence and sources. |
| 得分 / 指标 | score / metric | 得分是按规则给出的数值。指标说明怎样衡量表现，如有效配对的平均得分差或误触发率。 | A score is a numeric assessment under a rule. A metric defines a measure such as mean paired score change or false activation rate. |
| 归约函数 | Reducer | Evaluator 内部按同一用例的多次有效结果计算用例结果的函数。指标按冻结口径汇总可比用例。 | A function inside the Evaluator that combines valid repetitions of one case. Metrics aggregate comparable cases under the frozen rules. |
| 改善项 / 保留项 | improvement / preservation criterion | 改善项（`improve`）衡量目标问题是否解决，保留项（`preserve`）检查已有行为是否退步。 | The target checks whether the problem was fixed. A preservation criterion protects existing behavior. |
| 盲比 | blind comparison | 隐藏版本身份后比较交付物，适合开放式质量判断。偏好不能推翻必选项失败。 | Compares anonymous deliverables for open-ended quality. A preference cannot override a failed requirement. |

### 如何读对照结论 / Reading a comparison

用例结论按主要指标归为改善（`improved`）、持平（`unchanged`）或退步（`regressed`）。证据不足为未确认（`unconfirmed`），条件不匹配为不可比（`incomparable`）。下表只解释一对试跑中同一验收项的通过与失败变化。

A case can improve, remain unchanged, or regress on its primary metric. Insufficient evidence leaves it unconfirmed. Mismatched conditions make it incomparable. The table below describes pass and fail transitions for one criterion in a pair of trials.

| 基线 → 候选 / Baseline → Candidate | 改善项 / Target | 保留项 / Preservation |
|---|---|---|
| 失败 → 通过 / Fail → Pass | 改善 / Improved `improved` | 恢复通过 / Restored `restored` |
| 通过 → 通过 / Pass → Pass | 基线已通过 / Baseline passed `baseline_passed` | 保留 / Preserved `preserved` |
| 通过 → 失败 / Pass → Fail | 退步 / Regressed `regressed` | 退步 / Regressed `regressed` |
| 失败 → 失败 / Fail → Fail | 仍未通过 / Still failing `criterion_failed` | 仍未通过 / Still failing `criterion_failed` |

<a id="improvement"></a>

## 改进循环 / Improvement loop

[改进服务](../decisions/proposed/architecture/2026-12-14-improvement-contract.md)用 Exploration 管理一次改进，用 Attempt 记录每个改法。每次探索绑定一个 Improver。[Rules](../decisions/proposed/architecture/2026-12-14-rule-based-improvement.md) 根据规则修复并复查。[Harness²](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.md) 按模式决定停在提案、候选试跑还是组合交付。

The [improvement service](../decisions/proposed/architecture/2026-12-14-improvement-contract.en.md) manages a run as an Exploration and records each approach as an Attempt. Each exploration binds one Improver. [Rules](../decisions/proposed/architecture/2026-12-14-rule-based-improvement.en.md) proposes and rechecks repairs. [Harness²](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md) uses its mode to stop after a proposal, a candidate trial or delivery of a composition.

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| 改进服务 | Improvement | 管理探索的核心插件。核验权限、预算与结果，负责恢复、封存和交付。 | Core plugin that manages explorations. Checks permissions, budget and results. Owns recovery, sealing and delivery. |
| 改进方法插件 | Improver | 实现 `improve(context)` 的能力插件。根据反馈组织尝试，给出结果建议与依据。 | Capability plugin that implements `improve(context)`. It uses feedback to organize attempts and justify a proposed outcome. |
| 执行 Harness | Execution Harness | 执行方完成任务时使用的 Harness，是本次改进的目标。 | The Harness the Agent uses to perform the task. It is the target of this improvement run. |
| 改进 Harness | Improvement Harness | 探索开始时冻结的方法、角色、能力和经验快照。候选集合与推进位置归运行检查点。 | Snapshot of the method, roles, capabilities and experience at the start of an exploration. Checkpoints hold the candidate set and current progress. |
| 角色模板 | role template | 方法为特定角色和阶段定义的职责、证据边界与交付要求。Harness² 在内置模板中装配适用的领域提示词。 | The method defines duties, evidence limits and expected outputs for a role and stage. Harness² fills its built-in templates with applicable domain prompts. |
| 领域提示词 | domain prompts | Harness² 插件内置的工作描述、专业做法和公开检查依据。每个任务选一套基础提示词，最多追加一段类别指导。用户目标与保留项由 `goal` 和 `preserve` 表达。 | Work descriptions, professional practices and public checks built into the Harness² plugin. Each task uses one domain base and at most one passage of category guidance. Users specify goals and constraints through `goal` and `preserve`. |
| 递归自我改进 | recursive self-improvement (RSI) | 用改进结果指导后续改进。任务内继承修订和证据，跨任务复用确认的经验与组件。改进能力是否提高需另行验证。 | Results guide subsequent improvement. Revisions and evidence carry forward within a task. Confirmed lessons and components can transfer across tasks. Gains in the ability to improve require separate verification. |
| 探索 | Exploration | 一次改进的核心记录。以稳定标识关联目标、起点、冻结快照、尝试历史、预算、检查点和可选的最终回选。 | Central record for one improvement run. A stable ID links the goal, origin, frozen snapshot, attempts, budget, checkpoints and optional final selection. |
| 探索上下文 | exploration context | Improvement 从探索检查点和版本引用重建的目标、约束、预算与历史。运行控制由 RunContext 负责。 | Goals, constraints, budget and history that Improvement reconstructs from the exploration checkpoint and versioned references. RunContext handles run control. |
| 改进上下文 | ImprovementContext | 方法使用的只读探索视图、运行控制与受限操作。按授权提供所需能力。 | Read-only exploration view, run controls and restricted operations available to the method within its authorization. |
| 方法返回值 | ImprovementOutcome | 方法给出的候选、依据、停止原因、缺口和可选回选建议。由 Improvement 核验。 | Candidates, evidence, stop reason, gaps and optional selection proposal from the method. Improvement verifies them. |
| 改进结果 | ImprovementResult | 经核验的探索与候选引用，可附封存的回选、交付物和经验引用。 | Verified exploration and candidate references with optional sealed selection, file references and lessons. |
| 角色视图 | role view | 一次调用获准接收的任务说明、材料索引和受限读取入口。各角色独立获取。 | Instructions, a material index and restricted read access approved for one call. Each role receives its own view. |
| 材料索引 | material index | 按角色列出事件、差异、交付物和原件位置，供按需读取。同一视图内相同内容可共用一份，来源和样本身份分别保留。 | Lists events, diffs, deliverables and original locations for on-demand reading by a role. A view can share identical content while preserving each source and sample identity. |
| 改进模式 | improvement mode | Harness² 的停止位置和交付内容。三种模式均支持八种组件，编辑范围单独确定。 | Where Harness² stops and what it returns. All modes support eight components. Edit scope is set separately. |
| 建议 | Suggest | 单方向提案并登记候选修订，无需基线或试跑。行为尚未验证。 | Propose in one direction and register a revision without requiring a baseline or a trial. Behavior remains unverified. |
| 快速验证 | Quick | 对照基线隔离试跑一份新建或复用的候选修订，默认只做确定性检查。无组合或回选。 | Probe one new or reused candidate revision against a baseline in isolation. Use deterministic checks by default. No composition or selection. |
| 联合提案 | joint proposal | 任一模式在编辑范围内一起提出的多文件改动，共用一份修订和累计差异。显式应用后产生一份回执。 | A proposal in any mode that changes multiple files within the edit scope. The changes share one revision and cumulative diff. Explicit application produces one receipt. |
| 完整探索 | Full | 双方向提案、候选试跑、组合、独立试跑组合，最后只回选组合交付物。 | Propose in both directions, probe candidates, compose and run each composition independently. Select only from composition outputs. |
| 证据复用 | evidence reuse | 核验权限、版本和适用条件后引用已有记录。真实轨迹可支持提案。复用试跑须由 Evaluation 核对可比性，不产生新样本。 | Reference existing records after checking access, version and applicability. Real traces can support proposals. Evaluation checks comparability before trial reuse. Reuse adds no sample. |
| 模式升级 | mode upgrade | 新建关联探索，复用符合条件的工作并补齐缺口。恢复沿原模式和检查点继续。 | Start a linked exploration, reuse eligible work and fill gaps. Resume continues the original mode from its checkpoint. |
| 探索策略 | exploration strategy | 方法内部安排尝试的方式。Full 支持顺序与并行。 | How a method schedules attempts. Full supports sequential and parallel strategies. |
| 改进步骤 / 批次 | improvement step / batch | Full 的一步包括通用与领域提案、候选试跑、组合和组合试跑。批次是一组可并行调度的工作。 | A step in Full covers invariant and domain proposals, probes, composition and a composition trial. A batch groups work that can run concurrently. |
| 尝试 | Attempt | 一次探索中针对一个改法或组合决定的记录。关联起点、依据、至多一个确切修订和零到多份验证记录。 | Record of one approach or composition decision within an exploration. Links origins, evidence, at most one exact revision and any number of verification records. |
| 修复算子 | RepairOperator | 随 Harness² 发布的改动机制，说明适用条件、预期效果和风险，供提案参考。 | A change mechanism shipped with Harness² to inform proposals. It describes conditions, intended effects and risks. |
| 提案 | Propose / Proposal | Propose 根据同一起点与证据提出改法。Proposal 记录假设、依据、拟议差异和验证方法，经核对后关联修订。 | Propose generates changes from a common origin and evidence. A Proposal records the hypothesis, evidence, intended diff and test method. It links to a revision after verification. |
| 提案方向 / 提案方式 | direction / method | 方向指定通用流程（INV）或领域做法（DOM）。方式说明如何新建、修正或精简。 | The direction selects an invariant procedure (INV) or a domain practice (DOM). The method describes creation, refinement or simplification. |
| 父版本 / 参考版本 | parent / reference | 修订从父版本继承或合并内容。仅启发改法的版本列为提案依据。 | A revision inherits or merges content from parents. The proposal cites versions that only inspired the change. |
| 试跑 | Probe | Harness² 请求 Evaluation 隔离执行确切版本，取回 Trial 和证据引用。 | Harness² requests an isolated execution of an exact version from Evaluation and receives trial and evidence references. |
| 执行 / 评测 | execution / evaluation | 试跑组件提交任务，执行方完成任务。Evaluation 管理运行，按需调用 Scorer 判定和 Evaluator 汇总。 | The trial runner submits the task and the executing Agent performs the task. Evaluation manages the run and calls Scorers for verdicts and the Evaluator for aggregation as needed. |
| 组合 / 组合决定 | Compose / Composition | Compose 依据试跑证据决定合并改动、原样采用本批或历史修订、或保留起点。Composition 记录决定、来源与理由。每项决定均须另行试跑。 | Compose uses trial evidence to merge edits, adopt a current or historical revision, or keep the origin. A Composition records the decision, sources and rationale. Each decision requires a fresh trial. |
| 探索起点 | exploration origin | 本步改动的起始修订。顺序探索可从暂时退步的组合继续，基线保持不变。 | Starting revision for a step. Sequential exploration can continue from a regression while the baseline stays fixed. |
| 策略 / 步数 | strategy / steps | Full 中 K 表示顺序探索的连续步数或并行探索的独立组合数。并发上限另行控制。 | In Full, K counts successive steps in sequential exploration or independent compositions in parallel exploration. Concurrency is a separate limit. |
| 交付物回选 / 回选方 | deliverable selection / Selector | 仅 Full 回选，范围限于组合试跑。Selector 经 Evaluation 请求 Scorer 盲比多份有效交付物，Improvement 核验建议并封存 Selection。 | Only Full selects a delivery, and only composition trials qualify. The Selector requests a blind comparison of eligible deliverables from a Scorer through Evaluation. Improvement checks the proposal and seals the Selection. |
| 选择 | Selection | 探索结束时封存一次的回选记录。关联候选池、排除理由、对照依据、获选试跑与确切修订。 | The record sealed once at the end of exploration. Links the pool, exclusions, comparison evidence, winning trial and exact revision. |
| 尝试历史 | history | 本次改进中已发生的尝试及其引用，包括落选和中断记录。 | References to attempts in this improvement, including rejected and interrupted attempts. |
| 公开操作 | Operation | 具名命令使用的[调用契约](../decisions/proposed/architecture/2026-12-13-host-operations.md)，说明名称、用途、输入、输出和可能的影响。 | The [contract](../decisions/proposed/architecture/2026-12-13-host-operations.en.md) used by named commands. It declares a name, purpose, input, output, and possible effects. |
| 操作影响 | Effect | 操作可能读取材料、调用模型、执行任务、变更资产、写入工作区或导出。用于预览，授权另行核验。 | A possible read, model call, task execution, asset change, workspace write, or export. Used for previews. Authorization is checked separately. |
| 请求 | request | 入口对公开操作的一次调用。不同请求可推进同一运行。 | One invocation of a public operation. Multiple requests can advance one run. |
| 请求结果 | Result | 本次请求的状态、摘要、数据和下一步。查询完成不代表运行结束或任务通过。 | Status, summary, data, and next step for a request. A completed query implies neither a finished run nor a passing task. |
| 续接令牌 | continuation token | 让出时间片后定位原运行的检查点，不能代替批准或重置预算。 | Identifies a run checkpoint after a time slice yield. It grants no approval and cannot reset the budget. |
| 运行 / 运行状态 | run / RunState | 一次可跨请求推进的业务过程。EvaluationRun、SuiteRun 和 Exploration 各自保存身份、父运行引用、状态、原因、预算、消耗、版本和时间。 | A business process that can span requests. EvaluationRun, SuiteRun, and Exploration each retain identity, parent reference if any, status, reason, budget, usage, version, and timestamps. |
| 暂停 / 取消 / 停止 | pause / cancel / stop | 暂停在安全点让出，取消中止在途操作并暂停，停止结束本次运行。仅 `paused` 可恢复。运行状态与任务成败分开。 | Pause yields at a safe point. Cancel aborts in-flight work and pauses. Stop ends the run. Only `paused` can resume. Run status is separate from task success. |
| 操作标识 / 幂等 | operation ID / idempotency | 调用方用同一标识和输入重试同一操作时，取回原进度或结果。相同标识配不同输入会产生冲突。 | Retrying an operation with the same ID and input retrieves existing progress or results. Different input for the same ID causes a conflict. |
| 预算 | Budget | 允许的模型会话数、累计执行时间及改进步数。并发上限单列。 | Limits on model sessions, cumulative active time and improvement steps. Concurrency has its own limit. |
| 消耗记录 | Usage | 区分已用和预留名额、累计耗时及实际观测的 Token。父运行按子运行新增消耗结算。 | Distinguishes spent and reserved slots, accumulated time, and observed tokens. The parent settles only increases in child usage. |
| 累计执行时间 | cumulative active time | 各段运行时间之和。并行期间父级按经过时间计一次，暂停期间冻结剩余时间。 | Sum of active intervals. The parent counts concurrent elapsed time once. Pausing freezes remaining time. |
| 运行租约 | Lease | 限时授予一个执行者推进权。提交时核对有效租约和状态版本。 | Grants one worker temporary authority to advance a run. Commit checks both a valid lease and the state version. |
| 检查点 | checkpoint | 用已提交的业务记录和引用定位恢复位置。并行分支可分别保存结果。 | Committed records and references that identify where to resume. Parallel branches can save results independently. |
| 恢复 / 重跑 | resume / rerun | 恢复沿用原 `runId`，只补缺口。重跑在相同计划下新建运行。冻结条件改变需新建计划。 | Resume fills gaps in the original run. Rerun creates a new run of the same plan. Changed frozen conditions require a new plan. |

**如何计数。** Harness² 在 K 为 1 且无重试时，两个方向各尝试一次，组合再尝试一次。加上基线，共 **1 步、3 次尝试、4 次任务执行**。只有一份有效交付物时无需另调回选方。

**Counting example.** At K = 1 without retries, Harness² makes one attempt per direction and one composition attempt. Including the baseline, this gives **one step, three attempts and four task executions**. A sole valid output needs no Selector call.

<a id="changes"></a>

## 版本、写回与经验 / Versions, writes, and lessons

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| 改动 | change | 一项可审阅的修改，由 `changeId` 标识。一个改动可以有多份修订。 | A reviewable change with one identity and potentially multiple revisions. |
| 候选 / 修订 | candidate / revision | 候选表示待比较或采用的版本。修订固定整组改动的确切内容及依赖前提。用 `changeId` 和 `revision` 一起定位。 | A candidate is a version under consideration. A revision fixes the complete set of edits and dependency conditions. Identify it by `changeId` and `revision` together. |
| 差异 / 累计差异 | diff / cumulative diff | 与父版本对比可解释本步改动。从原始快照到完整修订的累计差异用于审阅和授权写回。 | A diff from a parent explains one step. The cumulative diff from the original snapshot to the full revision supports review and write approval. |
| 获选修订 | selected revision | 产生入选交付物的修订。回选不会切换活跃修订。 | The revision that produced the selected delivery. Selection leaves the active revision unchanged. |
| 活跃修订 / 活跃版本号 | active revision / activation version | 某项改动当前准备采用的修订。每次切换都会更新 `activationVersion`，即使切回同一内容。 | The revision currently active for a change. Each switch advances the activation version, even when returning to earlier content. |
| 审阅 / 评阅 | review / grading | 审阅查看改动与证据，支持用户作决定。评阅按验收项判断产物质量。 | Review informs a user's decision about a change. Grading assesses output against criteria. |
| 修订回选 | revision reselection | 经确认后把同一改动的旧修订重新设为活跃修订。区别于交付物回选，文件保持原样。 | After confirmation, reactivate an earlier revision of a change. This differs from delivery selection and leaves files unchanged. |
| 应用 | apply | 显式请求后，核验权限、确切版本和文件前提，将审阅过的差异写入真实工作区。 | On explicit request, check permissions, exact versions and file preconditions before writing the reviewed diff to the real workspace. |
| 回执 | receipt | 记录一次实际写入的对象和前后状态，供复查或撤销使用。 | Records the target and states before and after an actual write for later checks or undo. |
| 复查 / 撤销 | recheck / undo | 复查重新核实原问题或写入状态。撤销按回执逆转一次写入，遇到后续编辑须保护新内容。 | Recheck verifies a finding or write state. Undo reverses a recorded write while protecting later edits. |
| 反思 | reflection | 回看入选和落选修订，区分观察事实、可归因的改动与待检验假设。 | Examines selected and rejected revisions to separate observations, attributable effects, and hypotheses. |
| 经验 | lesson | 有来源、适用范围和失效条件的可复用做法。草案须经用户确认，后续任务复用前还要核验证据。 | A reusable practice with provenance, scope, and invalidation conditions. A draft needs confirmation and later evidence checks. |
| 留出验证 | holdout validation | 用没有参与提案或筛选的独立任务检验经验能否迁移。 | Tests whether a lesson transfers to a task kept out of proposal and selection. |

**三个版本可能不同。** 入选文件来自修订 A，改动的活跃修订仍是 B，磁盘上还是原版。要采用 A，先确认回选并重新审阅，再显式应用。若已经写入 B，先按 B 的回执处理已写入的内容。

**Three versions can differ.** The selected files came from revision A, the change still has B active, and the original remains on disk. To use A, confirm reselection, review it, and explicitly apply it. If B was already applied, use its receipt to address that write first.

<a id="plugins"></a>

## 插件、角色与运行环境 / Plugins, roles, and runtime

沿用[目标架构](../development/architecture.md)和 [Runtime 决策](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.md)的名称。插件提供能力，绑定确定本次使用的实现，作用域限定服务和资源的生命周期。

These terms follow the [target architecture](../development/architecture.en.md) and the [Runtime decision](../decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md). Plugins provide capabilities. Bindings select implementations. Scopes govern the lifetime of services and resources.

| 中文 | English | 含义与关系 | Meaning and relationship |
|---|---|---|---|
| 公开服务 | public service | 供模块间调用。每个核心插件通过一个[服务入口](../decisions/proposed/architecture/2026-12-13-core-plugins.md)提供分组操作。调用方只取得所需端口。 | For calls between modules. Each core plugin groups operations under [one public service](../decisions/proposed/architecture/2026-12-13-core-plugins.en.md). Callers receive only required ports. |
| 插件 | Plugin | 用 Cordis 注册服务和声明依赖的单元。Wombat 为它标明身份、行为修订号和能力。 | A unit that registers services and declares dependencies through Cordis. Wombat specifies its ID, behavior revision, and capabilities. |
| 宿主插件 | Host plugin | 宿主发现、安装和管理的产品包，可包含 Skill。Wombat 内部的 Agent 插件负责适配该宿主的交付要求。 | A product package that the host discovers, installs and manages. It can include Skills. The internal Wombat Agent plugin adapts delivery to the host. |
| 应用宿主 | application host | 按 [CLI 插件决策](../decisions/implemented/architecture/2026-12-22-cli-plugin.md)启动前端并选择内置实现，Runtime 负责装配。 | Under the [CLI plugin decision](../decisions/implemented/architecture/2026-12-22-cli-plugin.en.md), starts the interface and selects built-in implementations for Runtime to compose. |
| 宿主 Native | Host Native | 官方 Skill 引导当前 Agent 使用可见上下文和宿主工具，按需通过 `wombat-native` 调用业务操作。宿主调度子 Agent。 | The official Skill guides the current Agent to use visible context and host tools and call business operations through `wombat-native` as needed. The host schedules subagents. |
| Native CLI | Native CLI | 供宿主 Agent 调用的独立程序 `wombat-native`，与用户 CLI `wombat` 共用业务操作。 | The separate `wombat-native` executable for host Agents. It shares business operations with the user CLI `wombat`. |
| Agent CLI | Agent CLI | 目标 Agent 的命令行程序。Agent 插件通过它启动获准的独立会话。用户入口 `wombat` 和宿主入口 `wombat-native` 都可请求此能力。 | The target Agent’s command-line program. The Agent plugin uses it to start authorized independent sessions. Both the user interface `wombat` and the host interface `wombat-native` can request this capability. |
| 安装维护插件 | Maintenance | 按[安装维护提案](../decisions/proposed/architecture/2026-12-22-maintenance-plugin.md)检查和更新 Wombat 自身的受管安装。 | Checks and updates Wombat’s managed installation under the [maintenance proposal](../decisions/proposed/architecture/2026-12-22-maintenance-plugin.en.md). |
| 诊断规则集 | RuleSet | Diagnosis 用于检查事实的一组规则。Rules 是修复方法。 | A set of rules that Diagnosis uses to check facts. Rules is a repair method. |
| 报告导出器 | Exporter | 把获准的已提交结果写成独立文件，保留判定。 | Writes authorized, committed results to a separate file and preserves verdicts. |
| 产物读取器 | ArtifactReader | 从获准材料提取可追溯内容，供评阅使用。 | Extracts traceable content from authorized materials for review. |
| 前端插件 | interface plugin | 将用户输入映射到已声明的操作，管理本前端的文案、交互与展示。 | Maps user input to declared operations and owns copy, interactions and output for one interface. |
| 核心插件 | core plugin | 拥有领域规则和记录。Workspace 管资产，Evaluation 管评测运行，Improvement 管探索。 | Owns domain rules and records. Workspace manages assets, Evaluation manages evaluation runs and Improvement manages explorations. |
| 能力插件 | capability plugin | 提供可替换的实现，如执行、评阅或存储。 | Supplies a replaceable implementation for execution, grading or storage. |
| 插件包 | plugin package | 以独立职责和依赖边界组织源代码、导出、构建和测试。一个包可以注册多个组件。 | Groups source, exports, builds and tests by independent responsibility and dependencies. One package can register multiple components. |
| Cordis 组件 | Cordis component | 由 Cordis 按依赖注入、启用和释放的单元，可与同包其他组件分别装配。 | A unit that Cordis injects, activates and releases by dependency. Components in one package can activate independently. |
| Agent 插件 | Agent plugin | 由 Runtime 装配的内部插件，每个适配一个产品，声明可用状态、模型选项以及支持的 Harness、轨迹和会话能力。 | An internal plugin that Runtime loads. It adapts one product and declares availability, model options and supported Harness, trace and session capabilities. |
| 目标 Agent | target Agent | 用户希望改善其表现的产品。它决定 Harness 的原生布局和加载规则，试跑时默认为执行方选用的产品。 | The product whose performance the user wants to improve. It determines native Harness layout and loading rules. Trials default to the executing Agent. |
| Agent 选择 | AgentSelection | 某一角色选用的产品 `agent`、模型 `model` 和可选的推理强度 `effort`、速度 `speed`。Runtime 核验后生成绑定。 | A role’s choice of product `agent`, model `model` and optional `effort` and `speed`. Runtime verifies the selection before binding. |
| 当前 Agent | current Agent | 接收用户请求的产品。获准执行命令时可作为调用方，与目标 Agent 或执行方可以不同。 | The product receiving the user request. With command access it can call Wombat. The target and executing Agents may differ. |
| 调用方 | caller | 通过 CLI 发起请求的用户、脚本或 Agent。能启动 CLI 不代表有权执行计划或写回。 | A user, script or Agent that invokes the CLI. Access to the CLI alone grants no permission to execute plans or write changes. |
| 命令行接口 | CLI | [Wombat 的唯一对外入口](../decisions/proposed/architecture/2026-12-17-cli-only.md)。用户、脚本和 Agent 使用相同的具名命令。 | [Wombat’s sole public interface](../decisions/proposed/architecture/2026-12-17-cli-only.en.md). Users, scripts and Agents use the same named commands. |
| 改进方 | improvement role | 负责分析证据、提案、组合或反思的 Agent 或当前对话。Agent 和模型选择独立于方法插件。 | Agent or current conversation that analyzes evidence, proposes, composes or reflects. Agent and model selection is independent of the method plugin. |
| 执行方 | executing Agent | 用冻结的模型和设置完成试跑任务的 Agent。 | The Agent that runs the task with the model and settings fixed in the plan. |
| 评阅方 | reviewer | 依据获准材料独立评阅结果。需要模型时使用单独的只读会话。 | Assesses results independently from approved evidence. Uses a separate read-only session when a model is needed. |
| 试跑组件 | trial runner | Evaluation 内部负责[单次任务试跑](../decisions/proposed/architecture/2026-12-19-evaluation-trial-lifecycle.md)的组件。它装配隔离副本，通过执行会话原样提交任务，封存证据并确保释放资源。 | The internal Evaluation component that manages [one task trial](../decisions/proposed/architecture/2026-12-19-evaluation-trial-lifecycle.en.md). It stages the isolated copy, submits the unchanged task through the execution session, seals evidence and ensures resource release. |
| 工具要求 | tool requirement | 任务、Case 或必需的 Harness 资产可按名称指定必要工具。声明不授予权限，也无须列出完整依赖。 | A task, Case or required Harness asset can name a necessary tool. This grants no access and requires no full dependency list. |
| 环境提供者 | EnvironmentProvider | 发现并复用可信本机工具的能力插件。`bind()` 核验关键条件，`prepare(binding, context)` 为一次试跑准备隔离实例。 | A capability plugin that discovers and reuses trusted local tools. `bind()` checks key conditions. `prepare(binding, context)` prepares an isolated instance for one trial. |
| 环境绑定 | EnvironmentBinding | Plan 冻结的关键执行条件，含提供者、平台、工具程序指纹、可核实版本、隔离方式和权限上限。未知项单列。绑定不能证明依赖完全一致或工具实际被调用。 | Key conditions fixed in the Plan, including provider, platform, executable fingerprints, verifiable versions, isolation and permission limits. List unknowns separately. The binding cannot establish full dependency equivalence or actual tool use. |
| 执行环境 | Environment | 单个 Trial 的[隔离实例](../decisions/proposed/architecture/2026-12-19-execution-environment.md)。复用获准工具，提供受限的 `read`、`write` 和 `exec`，证据封存后释放。 | An [isolated instance](../decisions/proposed/architecture/2026-12-19-execution-environment.en.md) for one Trial. It reuses approved tools and provides scoped `read`, `write` and `exec` operations. Release it after sealing evidence. |
| 会话环境 | SessionEnvironment | Agent 获得的受限环境视图。只含本次目录、获准工具、有效权限及可选的命令执行能力。 | The limited view given to an Agent. It includes only session directories, approved tools, effective permissions and optional command execution. |
| 执行规格 / 执行结果 | ExecutionSpec / ExecutionResult | Evaluation 内部的单次执行输入与输出。规格固定任务和执行条件，结果记录实际情况与证据引用。判定另存。 | Internal inputs and outputs for one execution in Evaluation. The specification fixes the task and conditions. The result records observations and evidence references. Assessment is separate. |
| 会话提供者 | SessionProvider | Runtime 定义接口，Agent 插件实现。按选定的模型和权限打开会话，调用方决定角色。 | Runtime defines the interface. The Agent plugin opens a session with the selected model and permissions. The caller assigns the role. |
| 结构化调用 | StructuredCall | Runtime 通过只读会话请求结构化结果。角色定义材料与验收方式。 | Runtime requests a structured result through a read-only session. The role defines the materials and validation. |
| 角色调用记录 | RoleAttempt | 一次角色调用的输入摘要、结果和消耗。一个改进尝试可关联多次调用，也可不调用模型。 | Input summary, result and usage of one role call. An Attempt can involve several calls or run without a model. |
| 会话轮次结果 | SessionTurn | Agent 插件返回一次交互的响应与可观察事实。试跑组件据此采集执行证据并返回 ExecutionResult。 | The response and observations from one Agent interaction. The trial runner uses them to collect evidence and return an ExecutionResult. |
| 角色 | role | 一次调用的职责与可见材料范围。提案方建议修改，执行方完成任务，评阅方独立判断。 | A responsibility and a view of the evidence. The proposer suggests edits, the executing Agent performs the task, and the grader assesses it independently. |
| 模型 | model | 某个 Agent 提供的模型，按产品核实其标识和可用性。 | A model offered through an Agent. Verify its ID and availability for that product. |
| 推理强度与速度 | reasoning effort and speed | 每个角色按所选 Agent 和模型支持的选项分别设置，如中等推理强度和 Fast 模式。 | Settings selected per role from the options supported by the Agent and model, such as medium effort and Fast mode. |
| 会话 / 对话轮次 | session / turn | 会话承载交互或角色调用，turn 是一次对话推进。一个改进步骤可以包含多个会话。 | A session holds an interaction or role call. A turn advances the conversation once. One improvement step can use multiple sessions. |
| 运行时 | Runtime | 按操作装配服务，管理请求、进程和资源回收。业务模块各自管理运行历史。 | Composes services for an operation and manages requests, processes, and cleanup. Business modules own their run histories. |
| 运行上下文 | RunContext | 当前执行使用的取消信号、截止时间、进度出口和预算端口。恢复时重新创建。 | Cancellation signal, deadline, progress sink, and budget port for the current execution. Rebuilt on resume. |
| 端口 | port | 由消费方定义的最小接口，如执行任务所需的操作。能力插件实现端口。 | A narrow interface defined by a consumer and implemented by a provider. |
| 绑定 | Binding | 一次装配为消费方端口选定的插件、行为修订号与有效配置。实际执行条件由证据核验。 | The plugin, behavior revision, and effective configuration selected for a consumer port. Evidence verifies actual execution conditions. |
| 装配指纹 | assembly fingerprint | 由本次选中的绑定生成，用于恢复时核对相关配置和插件行为是否变化。 | Derived from selected bindings to detect changes in relevant configuration or plugin behavior on resume. |
| 作用域 | Scope | 服务实例和资源的生命周期边界。每个顶层请求有独立的请求作用域，需要隔离的执行各用一个子作用域。 | The lifetime boundary for service instances and resources. Each top-level request has its own request scope. Each execution that needs isolation gets a child scope. |
| 装配 / 依赖注入 | composition / dependency injection | 装配选择实现并核对依赖，注入将选定服务交给消费方。Runtime 通过 Cordis Core 注册插件并管理生命周期。 | Composition selects compatible providers. Injection supplies services to consumers. Runtime uses Cordis Core for registration and lifetimes. |
| 外部基准 / 裁判 | benchmark / judge | 基准提供固定任务与评分流程，裁判对封存的交付物独立评分。基线是对照参照，基准是评测体系。 | A benchmark supplies tasks and scoring procedures. Its judge scores sealed outputs. A baseline is a reference result within a comparison. |

### 能力与角色如何对应 / Mapping capabilities to roles

角色说明一次调用由谁负责，插件名说明由哪种实现提供能力。下表的名称用于设计讨论，具体绑定由运行时决定。

A role describes a responsibility in a call. A plugin name identifies a capability provider. These names refer to the design. Runtime resolves actual bindings.

| 消费方 / Consumer | 能力插件 / Provider | 职责 | Responsibility |
|---|---|---|---|
| Workspace、Evaluation、Improvement、Scorer | Agent 插件 / Agent plugin | 各消费方分别取得获准的原生规则、轨迹读取或会话能力。 | Each consumer receives only the authorized native rules, trace access or session capabilities it needs. |
| 入口、Improvement / Entry points, Improvement | Rules | `check` 检查，`read` 读原记录，`recheck` 重新取证。均不改变所选改进方法。 | `check` runs checks, `read` retrieves stored evidence and `recheck` collects fresh facts. All preserve the selected improvement method. |
| Evaluation | EnvironmentProvider | Evaluation 预检并冻结条件。试跑组件为每次任务试跑申请独立实例，提供者负责创建与释放。 | Evaluation checks and freezes conditions. The trial runner requests a separate instance per task trial. The provider creates and releases it. |
| Evaluation | Evaluator | 提供实验设计和汇总建议，无权直接派发。 | Supplies experiment designs and proposed summaries without dispatch authority. |
| Evaluation | Scorer | 按验收项判定或盲比。模型评分使用独立只读会话。 | Assesses criteria or compares outputs blindly. Model grading uses a separate read-only session. |
| Improvement | Improver | 接收改进上下文，编排方法并交回建议与依据。 | Receives the improvement context, orchestrates the method and returns proposals with evidence. |
| 核心插件与交互入口 / Core plugins and interfaces | Storage | 本地存储插件（Local Storage）为每个工作区管理文件和一个 SQLite 数据库。各模块通过独立端口读写，决定各自的状态变化。 | Local Storage manages files and one SQLite database per workspace. Each module uses its own ports and owns its state transitions. |

Harness² 的 Proposer（提案方）、Composer（组合方）和 Reflector（反思方）是方法内部角色。各自按授权读取证据，分别提交改法、组合决定或待确认的经验草案。

Proposer, Composer and Reflector are internal roles of Harness². Each reads authorized evidence and returns a proposed change, a composition decision or a draft lesson for confirmation, respectively.

<a id="usage"></a>

## 用词约定 / Usage conventions

- 产品文案优先描述用户正在做的事，如“运行回归集”。讨论模块依赖时使用 Workspace、Evaluation、Improvement 和 Runtime。命令、字段、协议值、文件名、模型标识和来源原文保持原样。
- 区分“回归测试”和“退步”。前者是检查方法，后者是对照结果。区分“组合候选”和“装配插件”，即使两者的英文都可能用 composition。
- “用量”在评测中指模型报告的 Token 消耗，执行与改进开销分列。未报告写“不可用”，只有明确为零时写 0。旧决策中的计费、历史查询和清理术语按原有上下文阅读。
- Use action words in product copy, such as “Run a suite.” Use module names for dependencies. Keep commands, fields, protocol values, file names, model IDs, and quoted source text unchanged.
- Distinguish a regression test from a regressed result. Specify whether composition combines candidates or connects plugins.
- Usage in evaluation refers to reported token consumption. Separate execution from improvement overhead. Missing usage is unavailable. Report zero only when known. Read historical billing, history, and cleanup terms in their original context.

维护时先核对[产品文案](product.md)与[双语流程](workflow.md)。新增概念时补上中英文名称、归属和相邻概念的区别。展示语言只影响面向人的文案。章节确认记录用于发现译文变化，翻译质量仍需人工审阅。

Follow the [copy rules](product.en.md) and [bilingual workflow](workflow.en.md). For each new concept, give both names, its owner, and its distinction from related terms. The presentation language affects human-facing text only. Section confirmation records detect changes. Translation quality still needs human review.

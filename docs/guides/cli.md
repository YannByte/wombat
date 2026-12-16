# Wombat 命令行操作指南

中文 | [English](cli.en.md)

假设 Agent 写月报时能算对总额，却经常漏写数据来源。怎样知道新指令有没有用？用同一份台账分别试跑原版和修改版，检查两件事。来源补齐了吗？总额还对吗？

| 你想做什么 | 从哪里开始 | 需要模型吗 |
|---|---|---|
| 检查指令、Skill、Hook 和工作流引用 | `wombat check` | 不需要 |
| 在当前 Agent 里描述问题 | 调用 Wombat 主 Skill | 需要 |
| 审阅已有结果 | `wombat view --project . --evaluation EVALUATION_ID` | 不需要 |
| 把同一项任务留到下次复跑 | 先用 `case_save` 收藏，再用 `suite_plan` 预览 | 收藏和预览不需要，试跑需要 |

在项目目录中打开终端，先运行 `wombat --version` 和 `wombat --help`。如果帮助中找不到 `check` 或 `view`，请核对终端实际调用的版本。用 `wombat system doctor --project . --json` 检查安装，或用 `wombat system update --check` 检查更新。安装和恢复步骤见[安装指南](installation.md)。

## 在当前 Agent 中开始

请 Wombat 主 Skill 检查月报流程。说明要检查哪份报告、必须列出哪些来源、哪些合计金额要保持正确。试跑前核对材料、模型服务和预算，排除凭据与无关文件。详见[隐私与本地数据](../reference/privacy.md)。

只检查本机配置时，在项目目录执行 `wombat check`。可用 `--agent codex` 缩小范围，用 `--json` 获取摘要和 `data` 中的结构化结果。检查不调用模型。 用 `wombat view CHECK_ID:FINDING_ID` 查看证据。要生成修复候选，运行 `wombat improve --from CHECK_ID:FINDING_ID`。Rules 会在隔离副本复查，工作区保持原样。

## 从已保存的任务开始

先试 `wombat eval 月报 --executor-agent codex --executor-model MODEL`，把 `MODEL` 换成执行模型。也可用 `--case CASE_ID` 精确选择任务，或用 `--suite SUITE_ID` 选择回归集。若任务名匹配多项，按提示选择。要改进月报，先预览目标、保留项、文件和预算。

```sh
wombat improve "Cite sources in the monthly report" --case CASE_ID --executor-agent codex --executor-model MODEL --strategy sequential --steps 1
wombat status ID
wombat resume ID
```

前两种计划命令只创建计划。可用 `--improver-model` 和 `--reviewer-model` 分别指定提案和评阅模型。用计划返回的 ID 查询或继续。遇到待批准请求，在终端运行 `wombat system approve ID`，这里用的是批准请求的 ID。核对后输入 `yes`，再重试原命令。拒绝后停止。加 `--json` 可查看完整数据和下一步。

**为执行方和改进方分别选择 Agent 与模型**

先用 `wombat agents` 查看各产品的可用状态与能力，再用 `wombat models --agent codex` 查询模型 ID、推理强度和 Fast 支持情况。`unknown` 表示尚未确认。查询不会试跑任务。请将示例中的模型 ID 换成本机可用的型号。

```sh
wombat improve "Cite sources in the monthly report" --case CASE_ID --executor-agent codex \
  --executor-model EXECUTOR --executor-effort medium --executor-fast \
  --improver-agent codex --improver-model IMPROVER --improver-effort high --improver-fast \
  --reviewer-agent codex --reviewer-model REVIEWER --reviewer-effort medium
```

执行方决定使用哪种 Harness 布局。示例为执行方和改进方开启 Fast，评阅方单独设置。未指定的角色沿用执行配置。切换 Agent 时须指定该产品的模型。切换 Agent 或模型后，未指定的强度和速度回到新模型的默认值。要加速评阅，加 `--reviewer-speed fast`。若无法确认选项，请核对对应角色后重新规划。使用 `--improver-agent current` 时省略其他改进方选项。单独运行 `wombat eval` 无需改进方。

脚本通过 `wombat system call` 调用 `agent_list` 和 `model_list`。在 `improvement_plan` 中用 `agent`、`model`、`effort` 和 `speed` 设置执行方，用 `improverAgent`、`improverModel`、`improverEffort` 和 `improverSpeed` 设置改进方。`baseline` 模式下，改进方的四个字段放入 `exploration`。评阅方使用 `reviewerAgent`、`reviewerModel`、`reviewerEffort` 和 `reviewerSpeed`。恢复时沿用已冻结的设置。

要验证其他任务是否受到影响，在 `wombat improve` 命令中加入 `--suite SUITE_ID`。例如，主任务要求月报列出来源，回归集检查总额和格式。可用 `--repetitions 3` 将每个用例重复三次，支持 1、3、5 次。计划固定同一目标文件的任务用例、输入、用途和次数。主任务也在回归集中时只计一次。回选后，Wombat 对获选修订重新执行配对验证，包括主任务。必要证据不齐、预算不足或保留项退步时，保留已封存的交付物选择，禁止推荐和写回。

脚本调用 `improvement_plan` 时，可传入 `suiteId` 或用 `caseSettings` 指定其他用例。主任务用途为 `improve`，其他任务默认为 `preserve`。可逐项设置 `purpose`、`repetitions` 和变化阈值 `threshold`。用途为 `observe` 的结果仅供查看。获选修订的 `summary` 按用例汇总，`samples` 列出各次配对的证据引用。

在另一个终端用 `wombat status ID` 核对运行，再按需要选择操作。

| 命令 | 对正在执行的调用有什么影响 | 可以继续吗 |
|---|---|---|
| `wombat pause ID` | 等当前调用完成，在下一次派发前暂停 | 可以 |
| `wombat cancel ID` | 立即请求中断在途调用，保留已完成的结果 | 可以 |
| `wombat stop ID` | 结束正在运行或已暂停的任务，保留已有结果 | 不可以 |

再次查询状态，确认操作已生效。要继续暂停的运行，执行 `wombat resume ID`。已用会话和时间仍计入预算。

Agent 需要分段执行时，用 `wombat resume ID --step-budget-ms 60000 --json` 将一次请求限制在 60 秒内。只有 `status` 为 `in_progress`、`next.operation` 为 `resume` 且返回了 `next.continueToken`，才用 `wombat resume ID --continue TOKEN --step-budget-ms 60000 --json` 自动续接。正在执行时只查进度。时间片连一次调用和清理都容纳不下时，增大时限后手动恢复。普通终端省略 `--json` 时会自动续接。

静态修复可在 `improvement_start` 中指定总时限 `timeoutMs`，默认 60000 毫秒。启动和恢复均可传入 `stepBudgetMs`。暂停后保留原时限和已完成的操作。只有最终验证通过并同时记录成功结束的任务才会返回推荐。查询状态时会再次核验证据。

脚本可在评测、回归集或探索的执行和恢复请求中传入 `stepBudgetMs`。评测返回的 `run.runState`、回归集和探索返回的 `runState` 记录状态、版本、累计用时、已用和预留会话数。仅当原运行因 `yielded` 暂停且有 `continueToken` 时，将令牌随原运行引用传给对应的恢复操作。重复使用旧令牌只查询进度。

审阅差异后，用 `wombat apply CHANGE_ID --revision REVISION` 申请写入。探索修订还要加上 `--evaluation ID --run RUN_ID --assessment ID`，引用所选候选的确切判定。用 `wombat undo RECEIPT_ID` 申请撤销。两次写入各自需要批准。

## 在本机检查工作区

下面的 `check`、`change_review` 等都是 `params.action` 的值。运行 `wombat system api harness --output-schema --json` 查看请求和结果的完整格式。每次向 `wombat system call --json` 的标准输入发送一个 JSON 对象。

**收到待批准请求时，请在终端审阅。** 当结果为 `status: waiting` 且 `next.operation` 是 `system.approve`，运行 `wombat system approve ID`，把 ID 换成 `next.continueToken`。核对工作区、材料、模型、预算或写入范围，输入 `yes` 批准后重试原请求。拒绝后停止。脚本不能代批。

把示例中的 `/path/to/project` 换成项目的绝对路径。以下命令适用于 macOS 和 Linux 的常用 Shell。

```sh
printf '%s\n' '{"method":"harness","params":{"action":"check","project":"/path/to/project"}}' | wombat system call --json
```

检查只读取项目文件，不执行工作流命令。项目含有 `.dsh` 目录，或在 `package.json` 中声明了 DSH 时，Wombat 默认检查 DSH。其余项目默认检查 Codex。要同时检查三个 Agent，可在 `params` 中加入 `"configurationAgents": ["codex", "claude-code", "dsh"]`。

### 从检查结果找到下一步

完整报告中的 `harnesses` 按 Agent 列出静态发现的资产、引用、依赖和发现缺口。`expected` 表示按当前规则预计可用。确认实际加载仍需运行证据。

| 问题 | 查看哪里 |
|---|---|
| 一共发现了多少问题 | `summary.totals` 统计整次检查。`summary.matched` 是本次匹配数，`summary.returned` 是摘要实际返回数。 |
| 是否漏查了文件 | `truncated` 表示扫描触及限制。`summary.coverage` 给出覆盖统计。`summary.reportPath` 指向包含全部发现项、已读文件和已查文档的本地记录。 |
| 某个问题有什么证据 | 用 `check_findings` 传入 `project` 和 `checkId`，可按相对路径 `path`、规则 `rule` 或状态 `status` 筛选。默认显示已确认问题和未确认项。用 `findingId` 取单条证据。 |
| 如何取得修复建议 | 发现项标记为 `repairable` 时，向 `improvement_start` 提交项目、检查和发现项标识。向 `improvement_status` 提交同一项目的 `project` 和返回的 `explorationId`，查询规则修复或任务改进的记录。 |
| 修改后问题是否解决 | 用 `recheck` 传入 `project` 和原 `checkId`。加 `findingId` 只复查一项。整次复查的 `changes` 区分新增、已解决、已移除、仍存在和无法匹配的发现项。 |

### 检查范围与限制

- **Skill 目录**。Wombat 默认检查项目根目录的 `skills/`。用 `sourceSkillRoots` 补充 `plugin/skills` 等相对路径。每个源码目录下按 `<name>/SKILL.md` 查找一层。实际检查的目录和排除项见 `coverage`。
- **DSH 配置**。Wombat 还检查 `.dsh/skills/` 和 `.agents/skills/`，包括直接放在目录下的 Markdown Skill。同名时优先使用 DSH 专用目录。检查范围包括 `package.json` 中 `dsh.bundle.patch` 指向的文件路径、YAML 列表结构、`scripts.check` 入口和已声明的 `prompts/` 目录中的 Markdown 文件。嵌入表达式按数据读取。确认配置如何合并、实际加载了什么，仍需 Agent 运行记录。
- **工作流引用**。Wombat 从引用所在的 Markdown 文件解析相对路径，并追踪工作流明确使用的材料。对于 Make，检查器在选定工作目录中查找单个写明名称的目标。目标由表达式生成或目录不明确时，结果可能是 `unconfirmed`。

通过插件操作时，请参阅[插件指南](plugin.md)。输入输出限制和退出码见 [CLI 参考](../../apps/cli/README.zh-CN.md)。

## 准备候选修订

如果 Rules 返回了候选，用 `change_review` 审阅差异。要修改项目的 `AGENTS.md`、`CLAUDE.md` 或 Agent 目录中的 `SKILL.md`，用 `propose` 提交项目绝对路径 `project`、文件相对路径 `path`、改进目标 `goal` 和完整的新内容 `content`。已有文件须提供原文的 SHA-256 摘要 `expectedSha256`。新建文件时传入 `expectedSha256: null`。

若要一起更新项目指令和 Skill，可在首次提案中通过 `additionalFiles` 添加最多七份文件，每份提供 `path`、`expectedSha256` 和 `content`。审阅 `files` 和完整差异后再决定是否应用。试跑结论适用于整组修改。若写入中断，先检查每项的 `written` 状态，再用原修订续写，或凭回执撤销已写入的部分。

在写入前检查候选时，用 `check` 提交 `project` 和 `candidate`，后者包含 `changeId` 与 `revision`。用 `change_review` 和 `changeId` 查看当前修订。加上 `revision` 可查看历史差异。要继续修改候选，用 `propose` 提交 `changeId`、当前 `activationVersion` 和完整的新 `content`，然后再次审阅。保存候选不会改写项目文件。

### 验证 Skill 发现与触发

用 `skill_evaluate` 传入候选的 `changeId`、`revision` 和 `agent`。路径须符合 Agent 的目录布局，例如 Codex 的 `.agents/skills/<name>/SKILL.md`。用 `files` 列出相关指令、其他可见 Skill 和依赖资源的项目相对路径。两侧使用同一份材料。新增 Skill 时，基线不含该 Skill。更新时，基线使用原文。

省略 `cases` 可单独检查发现情况。要在 Codex 隔离会话中验证触发，请指定固定的 `model`，并提供最多 24 条请求。

| `kind` | 月报 Skill 的示例请求 | 观察目标 |
|---|---|---|
| `positive` | 根据这份台账生成月报。 | 应该触发时能否命中 |
| `negative` | 只统一这份月报的标题格式。 | 相似请求是否误触发 |
| `explicit` | 请用 monthly Skill 生成报表。 | 显式指定后能否加载 |

只调整描述时设 `descriptionOnly: true`，保持其他部分不变。用 `split` 区分开发集 `development` 和留出集 `holdout`。调优时反复使用同一批开发请求。选定修订后，再用独立的留出请求验证。

结果分别列出静态发现、原生发现和每条请求的触发判定。Claude Code 和 DSH 目前只支持静态发现。Codex 需要可用模型和原生事件，证据不足时返回 `unconfirmed`。`reportPath` 指向该修订的评测记录。要知道月报是否写对，还要检查实际产物。

## 用同一份台账对照试跑

### 先确定验收标准

假设你已核对过 `ledger.csv`，本月总额为 12500。在 `criteria` 中，给“标明来源”设置 `purpose: "improve"`，给“总额正确”设置 `purpose: "preserve"`。参考答案只写进验收项，避免在 `prompt` 中透露答案。

验收项默认必选。若只想观察报告是否更易读，可为这项设置 `mandatory: false`。它会出现在对照结果中，不能单独证明改善或否决候选。每个计划至少需要一个必选项。自动改进必须同时有必选的改善目标和保留项。

下面的请求只为原版创建基线计划。把 JSON 保存为 `plan.json`，按实际情况替换项目路径、`MODEL_ID`、文件名和预期总额。在 macOS 或 Linux 中运行 `wombat system call --json < plan.json`。

```json
{
  "method": "harness",
  "params": {
    "action": "evaluation_plan",
    "mode": "baseline",
    "project": "/path/to/project",
    "target": "AGENTS.md",
    "agent": "codex",
    "model": "MODEL_ID",
    "prompt": "Prepare a monthly report from ledger.csv and save it as report.md.",
    "files": ["ledger.csv"],
    "criteria": [
      {"id": "sources", "purpose": "improve", "kind": "content", "path": "report.md", "rubric": "Each total cites its source in the ledger."},
      {"id": "total", "purpose": "preserve", "kind": "content", "path": "report.md", "rubric": "The monthly total is 12500."}
    ]
  }
}
```

已有候选时，删去示例中的 `mode`、`project` 和 `target`，改传 `changeId` 和 `revision`。默认分别执行基线和候选。若只想运行候选，加上 `mode: "candidate"`。

要复用上次的基线，把 `run.baseline` 中的 `evaluationId`、`runId`、`trialId` 和 `assessmentId` 一并传入 `baseline`。两次的任务、输入、范围、Agent、模型、验收项和单次时限须匹配，原始证据也须能核验。

### 选择证据和试跑范围

| 验收项 `kind` | 能回答的问题 | 如何设置 |
|---|---|---|
| `artifact` | 是否生成或修改了指定文件 | 指定相对路径 `path`，可用 `expectedSha256` 核对文件内容。 |
| `content` | 产物是否符合要求 | 指定 `path` 和判定说明 `rubric`。独立评阅会话接收任务、单次试跑的待评文本和标准。 |
| `command` | 指定命令是否成功执行 | 提供完整的单行 `command`。Codex 按隔离工作区根目录下的确切命令和退出事件判定。 |

如需匿名比较文字质量，用 `blind.path` 指定产物，用 `blind.dimensions` 指定比较维度。内容评阅和盲比都要求本次新增或修改的 UTF-8 文本。盲比每份文件最多 16 KiB。Codex 内容评阅可从只读目录按需读取本次试跑归档的完整文件。文本含身份线索时可能跳过盲比。即使盲比偏好某个版本，必选项失败仍须处理。

- **Codex** 支持命令和文件产物。基线目标可以是 `AGENTS.md` 或 `.agents/skills/<name>/SKILL.md`。默认范围 `effectiveScope` 为 `workspace`。若要同时测试个人配置，请通过 `wombat system call --json` 提交计划，将 `effectiveScope` 设为 `workspace+user`，并用 `userFiles` 列出相对个人主目录的路径。可选 `.codex/AGENTS.md`、`.codex/AGENTS.override.md` 或 `.codex/skills/<name>/SKILL.md`。
- **Claude Code 和 DSH** 支持静态检查、Skill 静态发现和选定原生记录的读取。它们无法开启执行或只读评阅会话。请明确选择具备所需会话能力的 Agent。Wombat 不会自动切换。

用 `files` 选择执行任务所需的材料。用 `source.path` 和可选的 `source.line` 记录纠正意见的出处。纠正文件须与执行材料分开。若提案包含 `domain-specific` 方向，选定行或全文须含非空白内容，且不超过 4096 字节。规划时会在执行基线前校验。仅使用 `invariant` 方向时，提案不读取纠正正文。

### 运行、恢复或重跑

用 `model` 指定执行模型。可另设 `reviewerModel` 用于评阅和探索提案，默认沿用执行模型。用 `maxSessions` 限制模型会话总数，`maxAttempts` 限制任务执行次数。

先检查 `plan.status`。若为 `blocked`，按 `capabilityGap` 提示处理。若为 `ready`，核对 `specs` 中的执行次数、材料和预算。确认后再启动试跑。

| 你要做什么 | 动作 | 传入的标识 |
|---|---|---|
| 首次执行计划 | `evaluation_run` | `evaluationId`、新的 `requestId` |
| 查看进度和证据 | `evaluation_status` | `evaluationId`，可加 `runId` 指定某次运行 |
| 中断、取消或可恢复失败后补做 | `evaluation_resume` | `evaluationId`、原 `runId`、新的 `requestId` |
| 上一次结束后重新执行 | `evaluation_rerun` | `evaluationId`、新的 `requestId` |
| 查阅指定判定 | `evaluation_assessment` | 用 `reference` 传入完整的 `run.baseline` 或 `run.candidate` |
| 用原证据重评 | `evaluation_rescore` | 同一 `reference` 和新的 `requestId` |

从脚本控制运行时，先查父运行的 `segmentId`。单次评测用 `evaluation_cancel` 加 `evaluationId` 和 `runId`，回归集用 `suite_cancel` 加 `project` 和 `suiteRunId`，探索用 `exploration_cancel` 加 `baseline`。要暂停或结束，将操作名中的 `_cancel` 换成 `_pause` 或 `_stop`。每次都要带上所查执行段的 `segmentId`，旧标识不会影响新一段。探索暂停后，向 `improvement_resume` 提交 `project`、`explorationId` 和暂停时的 `segmentId`。重新提交原请求只返回已有进度。

若不能匿名比较，用户可在项目终端运行 `wombat system review EVALUATION_ID`。有多次运行时加 `--run RUN_ID`。默认审阅候选，只有基线时审阅基线。可用 `--side baseline` 或 `--assessment ID` 指定要复核的版本。先核对试跑引用和文件，再输入审阅人、意见。内容标准可逐项输入 `pass` 或 `fail`，附上文件原文和理由。回车保留原判定，最后输入 `yes` 另存。人工判定记录来源和被复核的版本，保留原盲比缺口，不能补写 Agent 事件。

重评沿用冻结标准，内容评阅会再次请求模型批准。结果中的 `reference` 指向新判定，原判定与原对照保持不变。用例或探索的子运行须从父运行恢复。

**找回已提交的结果。** 脚本调用 `propose`、`evaluation_plan` 或 `lesson_propose` 时，可先生成并保存 `operationId`，例如 `monthly.2026-12.1`。标识限 1 至 128 个英文字母、数字、点、下划线、冒号或连字符。响应丢失后，在同一工作区用同一操作、标识和输入重发，即可找回原引用。改变输入要换新标识，否则会收到 `CHANGE_CONFLICT`。标识不代表用户批准。

同一运行请求重发时沿用原 `requestId`，Wombat 会返回已有运行。恢复时只补做未完成或证据已失效的试跑。评阅或盲比被取消后，可用已保存的产物重试。取消的会话计入会话预算，但不占用无效输出的重试次数。材料、候选、Agent 条件或相关插件绑定发生变化后，请新建计划。

## 查看离线报告并决定是否采用

运行 `wombat view --project . --evaluation EVALUATION_ID --open` 生成并打开本地 HTML。省略 `--open` 只生成报告并输出路径。要查看其他记录，请替换选择报告的参数。

| 要看的记录 | 参数 |
|---|---|
| 某次任务运行 | `--evaluation EVALUATION_ID --run RUN_ID` |
| 探索过程 | `--evaluation EVALUATION_ID --run RUN_ID --trial TRIAL_ID --assessment ASSESSMENT_ID`，使用原始基线的四个标识 |
| 候选差异 | `--change CHANGE_ID`，可加 `--revision REVISION` |
| Skill 触发评测 | `--skill EVALUATION_ID` |
| 批量回归 | `--suite SUITE_RUN_ID` |

先筛选回退与失败项，再检查未确认项。用 J 和 K 在筛选结果中切换。并排查看基线与候选的交付物，点击评审引文可定位原文。例如，原版漏了来源，候选补齐来源且总额仍为 12500，对应的结论是 `improved` 和 `preserved`。如果原版总额有误而候选修正了总额，保留项标为 `restored`（恢复通过）。它不能单独证明目标得到改善。任一侧缺少证据时仍标为 `unconfirmed`。如果原版已经列出了来源，两版都通过只能得到 `baseline_passed`。产物与输入副本完全相同，也无法证明本次重新生成过。

报告分别列出任务执行和评审的 Token 用量。没有调用评审模型时，评审用量为 0。Agent 只返回分项时，页面只展示已知分项。`unavailable` 表示缺少数据。

报告不能修改项目。批准写入前请在 Agent 中核对差异与证据，分享报告前请检查敏感信息。

### 用回执复查或撤销改动

应用与撤销分别批准。探索获批后，实际写入仍须审阅。

1. 用 `change_review` 再次核对差异。需要回选旧修订时，确认它有检查证据或有效的试跑证据。经确认后用 `change_reselect` 提交同一改动的 `changeId`、目标 `revision`、当前 `activationVersion`、`reason` 和 `requestId`。重复发送相同请求会返回原切换结果。
2. 单独确认写入。用 `change_apply` 提交审阅过的 `changeId`、`revision` 和最新的 `activationVersion`。引用试跑证据时，把候选的 `evaluationId`、`runId`、`trialId` 和 `assessmentId` 放入 `verification`。回选或应用探索推荐的修订时，用 `recommendation.verification` 提供最终验证依据。
3. 保存返回的 `receiptId`。用 `change_recheck` 和该回执核对文件。要撤销时，用 `change_undo` 提交同一回执。写入前会检查目标和依赖，撤销前会核对已写入的内容。发生冲突时，先查看后续编辑，再决定如何处理。

## 收藏任务，下次直接复跑

把一项可重复的任务保存为用例（Case），再将相关用例组成回归集（Suite）。例如，升级模型前可以重跑上月的台账，确认新模型仍会列出来源并算对总额。

### 从真实任务选择材料

用 `task_resolve` 提交 `project`、任务要求 `prompt` 和选定的 `materials`。每项提供相对路径 `path`、原文指纹 `sha256`、用途 `role` 和是否保留副本 `retain`。用途可选输入 `input`、轨迹 `trace`、交付物 `delivery` 或纠正 `correction`。确认留存范围后再提交。手工材料不能证明 Agent 实际加载了什么。

要从原生会话导入一轮任务，用 `task_resolve` 提交 `project`、`agent`、`sourceRef` 和空数组 `materials: []`。`sourceRef` 指向 Agent 记录目录内的文件。默认目录分别是 Codex 的 `~/.codex/sessions/`、Claude Code 的 `~/.claude/projects/` 和 DSH 的 `~/.dsh/sessions/`。多轮记录必须指定从 1 开始的轮次，例如 `session.jsonl#2`。DSH 还可读取 `.jsonl.zstd`。

确认后，Agent 插件只读打开所选文件，核对工作区并提取任务要求和该轮轨迹。Wombat 在本地保留 `native-trace.json`，其中可能包含命令和工具输出。轨迹无法证明全部加载行为。需要同时指定输入或交付物时，请手工提交材料。

用 `task_read` 和 `project`、`taskId` 查看缺口。加 `artifactId` 可读取对应材料的完整 Base64 内容。仅引用的文件发生变化后需要重新选择。用 `case_save` 提交 `fromTaskId`、`project`、`title` 和 `criteria` 即可收藏。用例只继承任务要求和输入，执行方看不到原交付物、轨迹或纠正。

### 保存和维护用例

- **从已有结果收藏**。用 `case_save` 提交 `project`、`title` 和已完成任务的 `fromEvaluationId`。收藏 Skill 触发评测时改用 `fromSkillEvaluationId`，并用 `probes` 重新提交原始请求及分组，供 Wombat 核对摘要。
- **请模型起草**。先确认模型和可发送的材料。`case_draft` 的 `from_correction` 模式使用纠正意见或失败证据，`from_skill` 模式使用目标 Skill 和选定的相邻 Skill。审阅草案后，另行调用 `case_save` 才会保存。
- **检查输入变化**。用 `case_list` 浏览，用 `case_get` 查看详情。默认的 `workspace_ref` 跟踪工作区文件。用例标为 `stale` 时，查看 `stalePaths` 中列出的文件，确认接受新内容后再用 `case_refresh` 刷新。如果台账已经更新，仍想用评测时的原件，请在 `case_save` 中同时指定 `fromEvaluationId` 和 `inputMode: "frozen_fixture"`。Wombat 从该计划首次完成的本地试跑中提取并核验输入，在 `provenance.trial` 中记录来源。归档缺失或损坏时会停止收藏。
- **维护和导出**。调用 `case_update`、`case_archive` 或 `case_export` 时，提供 `project`、`caseId` 和当前 `revision`。导出前准备脱敏副本 `redacted`，指定新的 JSON 文件绝对路径 `destination`。在终端核对副本和目的地后再批准。

在 `case_list` 返回的工作区目录中，每个用例对应 `cases/` 下的一份 YAML 文件。可以直接编辑或改名。保留文件中的 `id`。同一目录内出现重复标识时，请先处理副本。

### 选择回归方式

用 `suite_plan` 指定 `project`、`agent` 和 `mode`，按 `target`、`tags` 或 `caseIds` 筛选用例。要重复使用固定组合，在 `suites/` 下保存 YAML 文件，填写 `id` 和有序的 `caseIds` 列表。规划时传入 `suiteId`，省略 `caseIds` 和 `tags`。计划冻结用例及选定输入。后续编辑只影响新计划。

用 `repetitions` 指定每个用例执行 1、3 或 5 次。可在 `caseSettings` 里按 `caseId` 设置用途 `purpose`（`improve`、`preserve` 或 `observe`）、次数和变化阈值 `threshold`。有对照时，先读 `summary.cases`，再看 `summary.totals`。汇总按用途和指标分组，完整用例等权。缺少配对的用例保留缺口，不计入均值。

| 目的 | `mode` | 还要提供什么 |
|---|---|---|
| 重跑指定任务 | `regression` | 固定的 `model` |
| 同一套 Harness 下比较两个模型 | `model_upgrade` | `baselineModel` 和 `candidateModel` |
| 检查精简 Harness 是否损害原有行为 | `harness_pruning` | 固定的 `model`、候选的 `changeId` 和 `revision` |

核对预计会话数、时限和跳过原因。过时的用例会标为 `CASE_STALE` 并跳过，不能据此判断任务退步。确认后调用 `suite_run`，传入 `project`、`suiteRunId` 和 `requestId`。用 `suite_status` 查询进度。若状态为 `interrupted`，用 `suite_resume` 和新的 `requestId` 续跑原回归集。

## 还没有候选时，探索多种改法

要让改进方法参考静态发现，在 `findings` 中传入最多八组 `checkId` 和 `findingId`。直接提供任务时，将列表放在 `exploration` 中。Harness² 可针对候选修订复查这些发现，证据见 `attempts[].rechecks`。尚未解决的发现不阻止试跑。需要强制满足的前提用 `staticCheck` 指定。会话估算包括计划中的试跑和评阅，不含重试，可能高于批准的预算。实际消耗仍受预算限制。

已有用例时，向 `improvement_plan` 提交用例 ID、修订和目标。直接提供任务时，在 `improvement_plan` 中设置 `mode` 为 `baseline`，在 `exploration` 中写明改进目标 `goal`、要保留的行为 `preserve`、预算上限 `steps`、`maxSessions`、`timeoutMs`。改善项和保留项至少各设一条。会话预算包含基线、候选执行和各角色的模型调用。用 `exploration.improverModel` 指定提案模型，`reviewerModel` 指定评阅模型，`model` 指定执行模型。

执行前核对 `improvement.budget` 和多用例计划中的 `improvement.validation`。`plan.contextSha256` 关联冻结的改进计划。单独评测用 `evaluation_plan`，该操作不接受 `exploration`。

| 方向 | 适用情形 | 所需证据 |
|---|---|---|
| `invariant` | 需要一条通用规则，例如交付前核对来源 | 任务要求、基线证据或检查发现 |
| `domain-specific` | 需要一条业务规则，例如按指定台账列标注来源 | 任务材料、轨迹或 `source.path` 和 `source.line` 指定的获准纠正 |

**用当前会话提案。** 在 `wombat improve` 后加 `--improver-agent current`，或设 `improverSource` 为 `current` 并省略提案模型参数。双方向提案也由当前会话组合。若只想接手组合，将 `currentRoles` 设为 `["composer"]`。

出现 `awaiting_proposal` 时，请当前会话读取 `handoff.inputPath` 指向的本地文件，按需查看其中列出的证据。用 `exploration_submit` 传回 `baseline`、`handoffId`、`role` 和符合文件中契约的 `result`。同一提交可重发。当前会话不消耗额外模型会话，无法代交执行、评分或盲比结果。

基线完成后，带上 `run.baseline` 和唯一的 `requestId` 调用 `improvement_start`。两种方法都返回 `ImprovementResult`。用 `project` 和 `explorationId` 调用 `improvement_status`，查看方法版本、消耗、候选和证据缺口。需要逐批明细时，向 `exploration_status` 提交基线。`batches` 中每批的 `attempts` 记录各个改法和证据，`calls` 单独记录角色调用。用 `final.attemptId` 查找送验的尝试。同一请求可以重试。要改变条件，请新建计划。

Harness² 默认采用两个方向，顺序执行一步。用 JSON 调用时，在改进设置中用 `options.directions` 指定方向列表，用 `options.strategy` 指定策略。单方向对照省略策略和 `steps`。用 `--strategy sequential --steps 3` 连续改进三步，或用 `--strategy parallel --steps 3` 让三个组合方独立读取相同的六份试跑结果。两种策略都为三次基线、六次方向试跑和三次组合试跑安排预算。另计提案、组合、回选和最终验证的调用。

当前会话组合时，提交 `action`、`parents`、`reason` 和 `proposal`。合并时用 `merge`，列出至少两个父尝试并给出新提案。采用某个版本时用 `adopt`，列出一个父尝试。保留起点时用 `keep`，父列表为空。后两种操作的 `proposal` 为 `null`。三种决定都要重新执行任务。

查看 `selection.selected` 确认获选交付物。回选只比较有效的组合交付物。可在 `exploration.deliveryChecks` 中指定公开要求。查看 `verification.status` 和 `verification.reason` 了解验证结果。静态复查通过只代表原发现已解决。只有 `recommendation` 中的修订通过了推荐所需的验证。写回前仍需审阅差异并单独授权。

进程意外退出后，用 `wombat status ID` 查看状态。若显示 `paused` 和 `EXPLORATION_WORKER_LOST`，用 `wombat resume ID` 继续原轮次。脚本用 `improvement_status` 读取 `segmentId`，再与项目和探索 ID 一起传给 `improvement_resume`。查询状态不会启动任务。恢复时先核对子运行，保留完成的分支，只补未完成的步骤。已用会话和时间仍计入预算。总时限耗尽时显示 `stopped`。

## 让下一次任务复用已验证的经验

### 先复盘，再确认做法

交付选择封存后，向 `reflection` 提交 `baseline` 和 `attemptIds`。把主要尝试放在首位，其余位置只列出允许复盘的对照尝试。可以选择落选的尝试或保留原版的试跑。用 `selection` 引用回选理由，用 `尝试标识/验收项标识` 引用试跑观察。仅凭回选结果无法确认任务质量提升。

复盘正式评测时，向 `reflection` 提交候选的 `verification`。可用 `alternatives` 引用对照过同一基线的其他候选，用 `feedback` 记录取舍理由。只复盘一次用户纠正时，传入 `project`、`source`、`agent` 和 `model`。用 `reflection_review` 和 `reflectionId` 查看观察、可能成因、后续验证和局限。无法单独解释某项改动的作用时，只保留分析。当前会话也可以在 `reflection` 的 `suggestion` 中提交适用条件 `cue`、做法 `practice`、`observation`、`evidence`、`hypothesis`、`nextTest` 和 `limitation`。引用已核验的验收项标识或 `correction`，单独批准后保存。没有可迁移的经验时，用 `noEntry` 说明原因。多项改动无法独立归因时，还要按组件顺序提交 `edits`，逐项填写行号、证据、变化与局限。

1. 用 `lesson_propose` 指定 `project`、`agent`、`target` 和任务类别 `taskKey`。写明主题 `topic`、做法 `practice`、反例 `counterexample` 和失效条件 `invalidWhen`。可用 `dependencies` 锁定依赖文件，用 `criterion` 建议新增验收项。
2. 为用户约定提供 `source`。为试跑观察提供 `verification` 和改善项 `criterionId`。两者都可附上同一证据的 `reflectionId`。
3. 用 `lesson_review` 传入 `project` 和包含 `lessonId`、`revision` 的 `lesson`。单独确认该修订后，再调用 `lesson_confirm`。修改做法时用 `previous` 引用原修订，重新提议并确认。停用时用 `lesson_suspend` 说明 `reason`。

### 在新任务上验证

也可以直接编辑 `lessons/` 下的 Markdown 文件。正文或文件头有变动时，用 `lesson_review` 只传 `project` 和 `lesson.lessonId`，查看新版本并重新确认。文件内不能声明批准状态。

用 `lesson_query` 按工作区、Agent、目标和任务类别查询已确认经验。可用 `basis` 筛选用户约定 `convention`、试跑观察 `observation` 或留出验证 `holdout`。若经验冲突，由用户选择，以当前指示为准。

用 `improvement_plan` 开始改进时，默认按主用例 ID 查找经验。要在多个用例中复用同类经验，请指定相同的 `taskKey`。只有工作区、目标和 Agent 一致且依据仍有效的已确认经验才会入选。同一主题有多个可用版本时，自动选择会跳过该主题。用 `lessons` 明确指定要采用的版本。

在 `evaluation_plan` 中沿用同一 `taskKey`，用 `lessons` 指定最多四个确切修订，每个主题只选一项。计划会锁定这些修订。`lessonUses` 只记录实际新增的验收项和候选采用的新做法或组件。对同一文件应用其他修订不会自动使经验失效。撤销支撑该经验的修订会使它失效。前提改变后请重新规划。

例如，在同一路径换用次月台账。先不带经验，再只带这一条经验，分别提案并试跑。两次使用相同的次月台账、任务、Agent 和标准。将两份候选试跑引用分别作为 `control` 和 `treatment`，与 `project`、`lesson` 一起传给 `lesson_holdout`。只有当新增组件能单独解释这次改善，且所有必选项都通过时，Wombat 才会提议将这条经验升级为 `holdout`。新修订仍须单独确认。

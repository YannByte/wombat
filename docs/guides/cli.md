# Wombat 命令行操作指南

中文 | [English](cli.en.md)

假设 Agent 写月报时能算对总额，却经常漏写数据来源。怎样知道新指令有没有用？用同一份台账分别试跑原版和修改版，检查两件事。来源补齐了吗？总额还对吗？

| 你想做什么 | 从哪里开始 | 需要模型吗 |
|---|---|---|
| 检查指令、Skill、Hook 和工作流引用 | 通过 `wombat system call --json` 提交 `check` | 不需要 |
| 用自然语言说明问题，逐步确认改法 | `wombat agent --project .` | 需要 |
| 审阅已有结果 | `wombat view --project . --evaluation EVALUATION_ID` | 不需要 |
| 把同一项任务留到下次复跑 | 先用 `case_save` 收藏，再用 `suite_plan` 预览 | 收藏和预览不需要，试跑需要 |

在项目目录中打开终端，先运行 `wombat --version` 和 `wombat --help`。如果帮助中找不到 `agent` 或 `view`，请核对终端实际调用的版本。用 `wombat system doctor --project . --json` 检查安装，或用 `wombat system update --check` 检查更新。安装和恢复步骤见[安装指南](installation.md)。

## 让 Wombat 引导你改进

**先确认哪些材料可以交给模型。** 引导模式会把你的输入、近期对话和操作结果的摘要发给所选宿主的模型服务。请排除凭证和无关文件。只想查看配置时，可直接跳到“在本机检查工作区”。详见[隐私与本地数据](../reference/privacy.md)。

运行 `wombat agent --project .` 开始对话。默认宿主是 Codex。也可以用 `--host claude-code` 选择 Claude Code，用 `--model` 指定模型。宿主须能启动隔离会话。

> 请检查月报任务为什么漏写数据来源。希望每项总额都能追溯到台账，同时保留现有的汇总口径。先告诉我准备使用哪些文件。

### 逐步确认操作

看到 `pendingGate` 时，先核对操作、文件、模型、预算和差异。如果返回了 `reportPath`，可以先打开报告。起草用例、保存用例、试跑和写回文件需要分别确认。

| 你看到的状态 | 交互模式 | 单步模式 |
|---|---|---|
| `awaiting_approval`，同意当前方案 | `/approve GATE_ID` | `--approve GATE_ID` |
| `awaiting_approval`，拒绝当前方案 | `/reject GATE_ID` | `--reject GATE_ID` |
| `in_progress`，继续已批准的批量任务 | `/continue TOKEN` | `--continue TOKEN` |
| `completed`，本轮结束 | 查看答复，继续提问或输入 `/exit` | 查看 `reply` 和 `steps` |

`GATE_ID` 取自 `pendingGate.gateId`，`TOKEN` 取自最新的 `continueToken`。每次批准仅对当前操作有效。若要调整范围，先拒绝，再说明修改意见。批准已过期或材料已变化时，请重新审阅。

### 在脚本或插件中继续会话

用 `wombat agent step --project . --host codex --input "检查月报任务" --json` 执行一轮。记下返回的 `sessionId`。后续调用保持同一项目、宿主和模型，把示例中的大写占位符替换为实际值。

```sh
wombat agent status --project . --session SESSION_ID --json
wombat agent step --project . --host codex --session SESSION_ID --approve GATE_ID --json
```

先用第一条命令查看进度。只有当前会话正在等待批准，且你同意这项操作时，才执行第二条。忘记会话标识时，用 `wombat agent sessions --project . --json` 查找。

如果批准后会话中断，先查状态。Wombat 会核对运行记录或写入回执，把能确认的结果补回会话，不会重复执行操作。若仍显示 `CHECK_ACTION_STATUS`，当前分支会暂停。核对原操作的结果后，可用 `--session SESSION_ID --branch-from NODE_ID --input "继续检查"` 从先前已完成的节点另开分支。分支不会撤销已写入的改动。

批准或续跑批量任务时，可加 `--step-budget-ms 30000`。到达时间预算后，Wombat 会在两个用例之间暂停，当前用例可能运行超过 30 秒。若返回 `in_progress`，将上例的 `--approve GATE_ID` 换成 `--continue TOKEN`。

## 在本机检查工作区

下面的 `check`、`change_review` 等都是 `params.action` 的值。运行 `wombat system api harness --output-schema --json` 查看请求和结果的完整格式。每次向 `wombat system call --json` 的标准输入发送一个 JSON 对象。

**直接调用时，请在提交前确认操作。** 试跑、发送材料或写入文件的请求会直接执行，不会再弹出引导模式的确认提示。

把示例中的 `/path/to/project` 换成项目的绝对路径。以下命令适用于 macOS 和 Linux 的常用 Shell。

```sh
printf '%s\n' '{"method":"harness","params":{"action":"check","project":"/path/to/project"}}' | wombat system call --json
```

检查只读取项目文件，不执行工作流命令。项目含有 `.dsh` 目录，或在 `package.json` 中声明了 DSH 时，Wombat 默认检查 DSH。其余项目默认检查 Codex。要同时检查三个宿主，可在 `params` 中加入 `"configurationHosts": ["codex", "claude-code", "dsh"]`。

### 从检查结果找到下一步

| 问题 | 查看哪里 |
|---|---|
| 一共发现了多少问题 | `summary.totals` 统计整次检查。`summary.matched` 是本次匹配数，`summary.returned` 是摘要实际返回数。 |
| 是否漏查了文件 | `truncated` 表示扫描触及限制。`summary.coverage` 给出覆盖统计。`summary.reportPath` 指向包含全部发现项、已读文件和已查文档的本地记录。 |
| 某个问题有什么证据 | 用 `check_findings` 传入 `checkId`，可按相对路径 `path`、规则 `rule` 或状态 `status` 筛选。默认显示已确认问题和未确认项。用 `findingId` 取单条证据。 |
| 是否已有修复建议 | 发现项含 `changeId` 时，用 `change_review` 查看差异。 |
| 修改后问题是否解决 | 用 `recheck` 传入原 `checkId`。加 `findingId` 只复查一项。整次复查的 `changes` 区分新增、已解决、已移除、仍存在和无法匹配的发现项。 |

### 检查范围与限制

- **Skill 目录**。Wombat 默认检查项目根目录的 `skills/`。用 `sourceSkillRoots` 补充 `plugin/skills` 等相对路径。每个源码目录下按 `<name>/SKILL.md` 查找一层。实际检查的目录和排除项见 `coverage`。
- **DSH 配置**。Wombat 还检查 `.dsh/skills/` 和 `.agents/skills/`，包括直接放在目录下的 Markdown Skill。同名时优先使用 DSH 专用目录。检查范围包括 `package.json` 中 `dsh.bundle.patch` 指向的文件路径、YAML 列表结构、`scripts.check` 入口和已声明的 `prompts/` 目录中的 Markdown 文件。嵌入表达式按数据读取。确认配置如何合并、实际加载了什么，仍需宿主运行记录。
- **工作流引用**。Wombat 从引用所在的 Markdown 文件解析相对路径，并追踪工作流明确使用的材料。对于 Make，检查器在选定工作目录中查找单个写明名称的目标。目标由表达式生成或目录不明确时，结果可能是 `unconfirmed`。

通过插件操作时，请参阅[插件指南](plugin.md)。输入输出限制和退出码见 [CLI 参考](../reference/cli.md)。

## 准备候选修订

如果检查已返回 `changeId`，可直接审阅。要自己修改一个工作区 `SKILL.md`，用 `propose` 提交项目绝对路径 `project`、文件相对路径 `path`、改进目标 `goal` 和完整的新内容 `content`。已有文件须提供原文的 SHA-256 摘要 `expectedSha256`。新建文件时传入 `expectedSha256: null`。

用 `change_review` 和 `changeId` 查看当前修订。加上 `revision` 可查看历史差异。要继续修改候选，用 `propose` 提交 `changeId`、当前 `activationVersion` 和完整的新 `content`，然后再次审阅。保存候选不会改写项目文件。

### 验证 Skill 发现与触发

用 `skill_evaluate` 传入候选的 `changeId`、`revision` 和 `host`。路径须符合宿主的目录布局，例如 Codex 的 `.agents/skills/<name>/SKILL.md`。用 `files` 列出相关指令、其他可见 Skill 和依赖资源的项目相对路径。两侧使用同一份材料。新增 Skill 时，基线不含该 Skill。更新时，基线使用原文。

省略 `cases` 可单独检查发现情况。要在 Codex 隔离会话中验证触发，请指定固定的 `model`，并提供最多 24 条请求。

| `kind` | 月报 Skill 的示例请求 | 观察目标 |
|---|---|---|
| `positive` | 根据这份台账生成月报。 | 应该触发时能否命中 |
| `negative` | 只统一这份月报的标题格式。 | 相似请求是否误触发 |
| `explicit` | 请用 monthly Skill 生成报表。 | 显式指定后能否加载 |

只调整描述时设 `descriptionOnly: true`，保持其他部分不变。用 `split` 区分开发集 `development` 和留出集 `holdout`。调优时反复使用同一批开发请求。选定修订后，再用独立的留出请求验证。

结果分别列出静态发现、宿主发现和每条请求的触发判定。Claude Code 和 DSH 目前只支持静态发现。Codex 需要可用模型和原生事件，证据不足时返回 `unconfirmed`。`reportPath` 指向该修订的评测记录。要知道月报是否写对，还要检查实际产物。

## 用同一份台账对照试跑

### 先确定验收标准

假设你已核对过 `ledger.csv`，本月总额为 12500。在 `criteria` 中，给“标明来源”设置 `purpose: "improve"`，给“总额正确”设置 `purpose: "preserve"`。参考答案只写进验收项，避免在 `prompt` 中透露答案。

下面的请求只为原版创建基线计划。把 JSON 保存为 `plan.json`，按实际情况替换项目路径、`MODEL_ID`、文件名和预期总额。在 macOS 或 Linux 中运行 `wombat system call --json < plan.json`。

```json
{
  "method": "harness",
  "params": {
    "action": "evaluation_plan",
    "mode": "baseline",
    "project": "/path/to/project",
    "target": "AGENTS.md",
    "host": "codex",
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

要复用上次的基线，把 `run.baseline` 中的 `evaluationId`、`runId` 和 `trialId` 一并传入 `baseline`。两次的任务、输入、范围、宿主、模型、验收项和单次时限须匹配，原始证据也须能核验。

### 选择证据和试跑范围

| 验收项 `kind` | 能回答的问题 | 如何设置 |
|---|---|---|
| `artifact` | 是否生成或修改了指定文件 | 指定相对路径 `path`，可用 `expectedSha256` 核对文件内容。 |
| `content` | 产物是否符合要求 | 指定 `path` 和判定说明 `rubric`。独立评阅会话接收任务、单次试跑的待评文本和标准。 |
| `command` | 指定命令是否成功执行 | 提供完整的单行 `command`。Codex 按隔离工作区根目录下的确切命令和退出事件判定。 |

如需匿名比较文字质量，用 `blind.path` 指定产物，用 `blind.dimensions` 指定比较维度。内容评阅和盲比都要求本次新增或修改的 UTF-8 文本，每份最多 16 KiB。文本含身份线索时可能跳过盲比。即使盲比偏好某个版本，必选项失败仍须处理。

- **Codex** 支持命令和文件产物。基线目标可以是 `AGENTS.md` 或 `.agents/skills/<name>/SKILL.md`。默认范围 `effectiveScope` 为 `workspace`。引导会话不能选择个人文件。若要同时测试个人配置，请通过 `wombat system call --json` 提交计划，将 `effectiveScope` 设为 `workspace+user`，并用 `userFiles` 列出相对个人主目录的路径。可选 `.codex/AGENTS.md`、`.codex/AGENTS.override.md` 或 `.codex/skills/<name>/SKILL.md`。
- **Claude Code** 支持纯文本对照。配置 `ANTHROPIC_API_KEY` 并指定确切模型。目标可选 `CLAUDE.md` 或 `.claude/skills/<name>/SKILL.md`。用 `answer.txt` 验收最终回答。文件须为 UTF-8 文本，且不能包含空字节。每次编码后的请求最多 256 KiB，含任务、文件、修订和 JSON 格式开销。出现 `TEXT_INPUT_UNSUPPORTED` 时，请检查编码或精简材料后重新规划。会话没有工具，结果无法证明命令已执行或 Skill 已自动加载。
- **DSH** 目前支持静态检查。

用 `files` 选择执行任务所需的材料。用 `source.path` 和可选的 `source.line` 记录纠正意见的出处。纠正文件须与执行材料分开。

### 运行、恢复或重跑

先检查 `plan.status`。若为 `blocked`，按 `capabilityGap` 提示处理。若为 `ready`，核对 `specs` 中的执行次数、材料和预算。确认后再启动试跑。

| 你要做什么 | 动作 | 传入的标识 |
|---|---|---|
| 首次执行计划 | `evaluation_run` | `evaluationId`、新的 `requestId` |
| 查看进度和证据 | `evaluation_status` | `evaluationId`，可加 `runId` 指定某次运行 |
| 中断、取消或可恢复失败后补做 | `evaluation_resume` | `evaluationId`、原 `runId`、新的 `requestId` |
| 上一次结束后重新执行 | `evaluation_rerun` | `evaluationId`、新的 `requestId` |

同一请求重发时沿用原 `requestId`，Wombat 会返回已有运行。恢复时只补做未完成或证据已失效的试跑。评阅或盲比被取消后，可用已保存的产物重试。取消的会话计入会话预算，但不占用无效输出的重试次数。材料、候选或宿主条件发生变化后，请新建计划。

## 查看离线报告并决定是否采用

运行 `wombat view --project . --evaluation EVALUATION_ID --open` 生成并打开本地 HTML。省略 `--open` 只生成报告并输出路径。要查看其他记录，请替换选择报告的参数。

| 要看的记录 | 参数 |
|---|---|
| 某次任务运行 | `--evaluation EVALUATION_ID --run RUN_ID` |
| 探索过程 | `--evaluation EVALUATION_ID --run RUN_ID --trial TRIAL_ID`，使用原始基线的三个标识 |
| 候选差异 | `--change CHANGE_ID`，可加 `--revision REVISION` |
| Skill 触发评测 | `--skill EVALUATION_ID` |
| 批量回归 | `--suite SUITE_RUN_ID` |

先筛选回退与失败项，再检查未确认项。用 J 和 K 在筛选结果中切换。并排查看基线与候选的交付物，点击评审引文可定位原文。例如，原版漏了来源，候选补齐来源且总额仍为 12500，对应的结论是 `improved` 和 `preserved`。如果原版已经列出了来源，两版都通过只能得到 `baseline_passed`。产物与输入副本完全相同，也无法证明本次重新生成过。

报告分别列出任务执行和评审的 Token 用量。没有调用评审模型时，评审用量为 0。宿主只返回分项时，页面只展示已知分项。`unavailable` 表示缺少数据。

页面不会写回项目。若页首有 `/approve` 命令，确认同意后再复制到原会话执行。报告可能包含审批标识、产物和差异，分享前请检查敏感内容。

### 用回执复查或撤销改动

1. 用 `change_review` 再次核对差异。需要回选旧修订时，确认它有检查证据或有效的试跑证据。经确认后用 `change_reselect` 提交同一改动的 `changeId`、目标 `revision`、当前 `activationVersion`、`reason` 和 `requestId`。重复发送相同请求会返回原切换结果。
2. 单独确认写入。用 `change_apply` 提交审阅过的 `changeId`、`revision` 和最新的 `activationVersion`。引用试跑证据时，把候选的 `evaluationId`、`runId` 和 `trialId` 放入 `verification`。回选或应用探索生成的候选时，须提供对应修订的 `verification`。
3. 保存返回的 `receiptId`。用 `change_recheck` 和该回执核对文件。要撤销时，用 `change_undo` 提交同一回执。写入前会检查目标和依赖，撤销前会核对已写入的内容。发生冲突时，先查看后续编辑，再决定如何处理。

## 收藏任务，下次直接复跑

把一项可重复的任务保存为用例（Case），再将相关用例组成回归集（Suite）。例如，升级模型前可以重跑上月的台账，确认新模型仍会列出来源并算对总额。

### 保存和维护用例

- **从已有结果收藏**。用 `case_save` 提交 `project`、`title` 和已完成任务的 `fromEvaluationId`。收藏 Skill 触发评测时改用 `fromSkillEvaluationId`，并用 `probes` 重新提交原始请求及分组，供 Wombat 核对摘要。
- **请模型起草**。先确认模型和可发送的材料。`case_draft` 的 `from_correction` 模式使用纠正意见或失败证据，`from_skill` 模式使用目标 Skill 和选定的相邻 Skill。审阅草案后，另行调用 `case_save` 才会保存。
- **检查输入变化**。用 `case_list` 浏览，用 `case_get` 查看详情。默认的 `workspace_ref` 跟踪工作区文件。用例标为 `stale` 时，查看 `stalePaths` 中列出的文件，确认接受新内容后再用 `case_refresh` 刷新。需要保留当时的台账时，可在保存任务用例时指定 `inputMode: "frozen_fixture"`。
- **维护和导出**。调用 `case_update`、`case_archive` 或 `case_export` 时，提供 `project`、`caseId` 和当前 `revision`。导出前准备脱敏副本 `redacted`，指定新的 JSON 文件绝对路径 `destination`，确认后传入 `confirmed: true`。

### 选择回归方式

用 `suite_plan` 指定 `project`、`host` 和 `mode`，按 `target`、`tags` 或 `caseIds` 筛选用例。

| 目的 | `mode` | 还要提供什么 |
|---|---|---|
| 重跑指定任务 | `regression` | 固定的 `model` |
| 同一套 Harness 下比较两个模型 | `model_upgrade` | `baselineModel` 和 `candidateModel` |
| 检查精简 Harness 是否损害原有行为 | `harness_pruning` | 固定的 `model`、候选的 `changeId` 和 `revision` |

核对预计会话数、时限和跳过原因。过时的用例会标为 `CASE_STALE` 并跳过，不能据此判断任务退步。确认后调用 `suite_run`，传入 `project`、`suiteRunId` 和 `requestId`。用 `suite_status` 查询进度。若状态为 `interrupted`，用 `suite_resume` 和新的 `requestId` 续跑原回归集。

## 还没有候选时，探索多种改法

在基线计划中加入 `exploration`，写明改进目标 `goal`、要保留的行为 `preserve`、探索方向 `directions` 和预算上限 `maxRounds`、`maxSessions`、`timeoutMs`。改善项和保留项至少各设一条。会话预算包含基线、候选执行和各角色的模型调用。

| 方向 | 适用情形 | 所需证据 |
|---|---|---|
| `invariant` | 需要一条通用规则，例如交付前核对来源 | 基线失败的证据 |
| `domain-specific` | 需要一条业务规则，例如按指定台账列标注来源 | 用 `source.path` 和 `source.line` 选定获准使用的纠正原文 |

运行基线后，把 `run.baseline` 作为 `baseline`，连同 `requestId` 传给 `exploration_run`。每次执行一轮。两个方向各自提案，与同一基线比较。两份对照都有明确结果时，组合评阅可建议保留原版、选用已有候选或合并改法。合并后的候选要单独试跑。

用 `exploration_status` 和 `baseline` 查看历轮记录。按候选的 `evaluationId` 查询逐项证据，再审阅 `recommended` 中的修订。没有合格修订时保留原版。

要继续探索，找到最近一次产生合格候选的轮次。把合格候选的 `verification` 作为 `startFrom`，附上 `reason` 和新的 `requestId`。后续提案以所选修订为起点，仍与原始基线比较。

进程意外退出后，先检查 `exploration_status` 是否返回 `EXPLORATION_WORKER_LOST`。中断的轮次和已用会话仍计入预算。若状态为 `ready`，可以继续探索。若从未产生合格候选，使用新的请求标识从基线开始，省略 `startFrom` 和 `reason`。

## 让下一次任务复用已验证的经验

### 先复盘，再确认做法

用 `reflection` 提交候选试跑的 `verification`。可用 `alternatives` 引用对照过同一基线的其他候选，用 `feedback` 记录取舍理由。只复盘一次用户纠正时，传入 `project`、`source`、`host` 和 `model`。用 `reflection_review` 和 `reflectionId` 查看观察、可能成因、后续验证和局限。无法单独解释某项改动的作用时，只保留分析。

1. 用 `lesson_propose` 指定 `project`、`host`、`target` 和任务类别 `taskKey`。写明主题 `topic`、做法 `practice`、反例 `counterexample` 和失效条件 `invalidWhen`。可用 `dependencies` 锁定依赖文件，用 `criterion` 建议新增验收项。
2. 为用户约定提供 `source`。为试跑观察提供 `verification` 和改善项 `criterionId`。两者都可附上同一证据的 `reflectionId`。
3. 用 `lesson_review` 传入 `project` 和包含 `lessonId`、`revision` 的 `lesson`。单独确认该修订后，再调用 `lesson_confirm`。修改做法时用 `previous` 引用原修订，重新提议并确认。停用时用 `lesson_suspend` 说明 `reason`。

### 在新任务上验证

用 `lesson_query` 按工作区、宿主、目标和任务类别查询已确认经验。可用 `basis` 筛选用户约定 `convention`、试跑观察 `observation` 或留出验证 `holdout`。若经验冲突，由用户选择，以当前指示为准。

在 `evaluation_plan` 中沿用同一 `taskKey`，用 `lessons` 指定最多四个确切修订，每个主题只选一项。计划会锁定这些修订。`lessonUses` 只记录实际新增的验收项和候选采用的新做法或组件。对同一文件应用其他修订不会自动使经验失效。撤销支撑该经验的修订会使它失效。前提改变后请重新规划。

例如，在同一路径换用次月台账。先不带经验，再只带这一条经验，分别提案并试跑。两次使用相同的次月台账、任务、宿主和标准。将两份候选试跑引用分别作为 `control` 和 `treatment`，与 `project`、`lesson` 一起传给 `lesson_holdout`。只有当新增组件能单独解释这次改善，且所有必选项都通过时，Wombat 才会提议将这条经验升级为 `holdout`。新修订仍须单独确认。

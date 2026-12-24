# Wombat 命令行操作指南

中文 | [English](cli.en.md)

假设 Agent 写月报时能算对总额，却经常漏写数据来源。怎样知道新指令有没有用？用同一份台账分别试跑原版和修改版，检查两件事。来源补齐了吗？总额还对吗？

| 你想做什么 | 从哪里开始 | 需要模型吗 |
|---|---|---|
| 检查指令、Skill、Hook 和工作流引用 | `wombat diagnose` | 不需要 |
| 在当前 Agent 里描述问题 | 请 Agent 运行 Wombat CLI | 需要 |
| 审阅已有结果 | `wombat report ID` | 不需要 |
| 把任务留到下次复跑 | 用 `wombat case save` 收藏，用 `wombat suite run` 复跑 | 仅复跑需要 |

在项目目录中打开终端，先运行 `wombat --version` 和 `wombat --help`。如果帮助中找不到 `diagnose` 或 `view`，请核对终端实际调用的版本。用 `wombat system doctor --json` 检查安装，或用 `wombat system update --check` 检查更新。安装和恢复步骤见[安装指南](installation.md)。

Wombat 默认跟随[终端和系统语言](../i18n/product.md)。临时切换用 `wombat --lang en` 或 `wombat --lang zh`。设置 `WOMBAT_LANG` 可固定语言。

## 直接执行或预览

`improve`、`eval`、`compare` 和 `suite run` 默认执行，可能消耗模型会话。`--json` 只改变输出格式。用 `--agent` 和 `--model` 指定执行方与模型，替换旧的 `--executor-agent` 和 `--executor-model`。

- 加 `--dry-run` 只查看已知范围、条件和预算。不会调用模型、试跑或保存执行计划。评估预览会列出跳过原因，已知要跳过的用例不计入预估会话数。执行时会重新核对，实际费用可能变化。
- 脚本需要分段执行时，加 `--save-plan` 保存计划，再用 `wombat resume ID` 启动。需要当前会话提供材料时，按返回的指令提交答复。
- 短引用只在当前项目有效。用 `wombat diagnose show D_REF:1` 查看首个问题，用 `wombat improve --from D_REF:1` 修复可自动处理的问题。
- 用 `wombat report R_REF` 查看运行结果，按需加 `--tasks`、`--diff`、`--evidence`、`--usage` 或 `--details`。用 `wombat report R_REF --html` 在项目外保存离线只读快照。先看建议和退化轮次。命令引用可定位改动行，不能证明因果。若差异报告给出改动短引用，用 `wombat report C_REF --evidence` 返回对应轮次。用 `wombat compare --suite NAME --change C_REF --agent codex --model MODEL` 复测修订。
- 核对差异后用 `wombat apply C_REF` 写回，用 `wombat undo U_REF` 撤销。两者均可加 `--dry-run` 预览。请将示例中的引用换成实际输出，脚本可从 `references` 读取。

## 在当前 Agent 中开始

请有命令执行权限的 Agent 用 Wombat CLI 检查月报流程。说明要检查哪份报告、必须列出哪些来源、哪些合计金额要保持正确。试跑前核对材料、模型服务和预算。详见[本地数据与模型调用](../reference/privacy.md)。

从其他目录运行时，用 `--project PATH` 指定项目。审阅、应用和撤销都要选择原项目。调用方负责授权。可信启动程序可用环境变量限制子进程，任务文件不能授予权限。

- `WOMBAT_ALLOWED_EFFECTS` 接受逗号分隔的 `read,asset,model,execute,write,export`。只检查用 `read`。生成或恢复 Rules 修复用 `read,asset`。应用与撤销还需 `write`。
- `WOMBAT_ALLOWED_MODELS` 接受逗号分隔的模型 ID。请包含所选的执行、改进和评阅模型。
- `WOMBAT_MAX_SESSIONS` 是会话预算上限，须为正整数。恢复时同时检查冻结计划和当前限制。收到 `POLICY_DENIED` 后缩小范围或重新规划。若 Agent 能改写环境变量，请用宿主或操作系统限制权限。

只检查本机配置时，在项目目录执行 `wombat diagnose`。可用 `--agent codex` 缩小范围，用 `--json` 获取摘要和 `data` 中的结构化结果。检查不调用模型。用 `wombat view CHECK_ID:FINDING_ID` 查看证据。要生成修复候选，运行 `wombat improve --from CHECK_ID:FINDING_ID`。Rules 会在隔离副本复查，工作区保持原样。

在 Skill 中用 `工作目录：app/` 指定相对项目根目录的位置。Shell 代码块中的 `cd app` 只影响当前块。目录含变量时，检查会标为未确认。静态检查可以读取指向项目内的共享指令和 Skill。链接越界、失效或循环时，请查看检查报告的排除项。链接不会授予写权限。

若 `hook.target` 提示 Codex Hook 依赖 `CLAUDE_PROJECT_DIR`，请显式提供项目根目录，或在 Git 工作树内用 `git rev-parse --show-toplevel` 定位。检查不会运行 Hook，请在实际宿主中验证。

## 从一次对照开始

在项目根目录准备台账 `ledger.txt` 和候选指令全文 `next.md`。`--change` 接受文件时，用它在试跑中替换 Agent 入口。已有修订时，改用 `--change CHANGE_ID` 对照整份修订。把 `MODEL` 换成可用的模型。后续命令使用上一步的实际标识。回归示例需要第二个已保存用例。

```sh
wombat compare --task "Write report.txt" --input ledger.txt --change next.md --expect "Cite the ledger" --preserve "Keep totals" --agent codex --model MODEL
wombat report EVALUATION_ID --usage
wombat case save --from EVALUATION_ID --name monthly
wombat case list --fields id,title,status --jsonl
wombat suite create reports --cases CASE_ID,OTHER_ID
wombat suite run reports --agent codex --model MODEL --trial-timeout-ms 120000 --timeout-ms 600000
wombat suite results SUITE_RUN_ID --failed
wombat suite diff FIRST_ID SECOND_ID
```

`compare`、`eval` 和 `suite run` 默认单次限时 120 秒，用 `--trial-timeout-ms` 设置 1000 至 300000 毫秒。Suite 整轮默认 300 秒，用 `--timeout-ms` 设置，最长 1800000 毫秒。单次上限不能超过总预算。只缩短总预算时，默认单次上限随之缩短。

单次超时返回 `EVALUATION_TIMEOUT` 和非零退出码。若有 `next.operation=resume`，用原 ID 执行 `wombat resume ID`。已完成且证据完好的试跑会复用。会话、重试或整轮时间耗尽时，请重新规划。`wombat report ID --usage --json` 包含失败和重试的用量。计数缺失时，总量标为 `unavailable`，`observedSubtotal` 只包含已上报的部分。

也可运行 `wombat compare --file monthly.yaml --agent codex --model MODEL`。支持相同字段的 JSON 文件。材料路径相对项目根目录。单个字段只用一种输入方式。自然语言验收默认评阅 `report.txt`，可用 `--artifact` 更改。只检查产物存在时省略文字标准，核查命令证据可用 `--check "make test"`。

用 `--artifact FILE --artifact-sha256 HASH` 按文件字节验收。命令和文件检查无需模型评审。`cd app && npm test` 成功可证明两条命令都成功。管道、`||` 或分号前的子命令没有独立退出码时，结果为未确认。必选的命令或文件检查失败后，跳过该候选的内容评审和盲评。对照中的基线仍保留内容评审。

```yaml
name: monthly
task: Write report.txt
inputs: [ledger.txt]
target: AGENTS.md
change: next.md
artifact: report.txt
expect: Cite the ledger
preserve: Keep totals
```

`wombat task import` 接受只含 `task` 和 `inputs` 的文件。`task list` 和 `task show ID` 查看记录。`case save --file` 使用上面的定义并去掉 `change`。用 `case show ID` 查看修订。它和 `case list` 都显示 `health` 和 `stalePaths`。用 `compare --case CASE_ID --change CHANGE_ID` 和执行模型对照已有候选。

仅对照已保存的用例或回归集时，可以用 `--repetitions` 选择 1、3 或 5 轮。例如，执行 `wombat compare --suite api-checks --change CHANGE_ID --agent codex --model MODEL --repetitions 3 --dry-run` 预览范围。单个用例可将 `--suite api-checks` 换成 `--case CASE_ID`。确认后去掉 `--dry-run` 执行。

用 `lesson suggest --from EVALUATION_ID` 提交有证据的做法，按 `--help` 补充主题、做法、反例和失效条件。也可以用 `--source FILE --target AGENTS.md` 记录约定。用 `lesson list` 和 `lesson review ID` 查看后，执行 `lesson confirm ID --revision HASH`。验证时用独立材料分别对照，保持 `--task-key` 相同，仅处理组指定 `--lesson ID --lesson-revision HASH`。运行 `lesson test ID --revision HASH --control CONTROL --treatment TREATMENT` 核对两份评测证据。确认本身不能证明迁移有效。

两组可以使用同一份 `--change next.md`。处理组在 `compare` 命令里加上 `--lesson ID --lesson-revision HASH --apply-lesson`，将确认过的一行指令追加到试跑候选。工作区和输入文件保持原样。已注册的修订不支持此选项。用 `report EVALUATION_ID --json` 查看 `lessons[].application`。`reference` 表示仅引用，`criterion` 表示新增验收标准，`candidate` 表示候选中有新增指令。只有经过独立材料验证的组件才能证明迁移收益。`lesson test` 返回 `improved` 时，新版本仍需确认。

同一评测重跑后须指定运行。对 `status`、`resume`、`report`、`case save --from` 和 `lesson suggest --from` 使用 `--run RUN_ID`。详情命令 `eval status` 使用 `--run-id`，`case create` 和 `case draft` 使用 `--from-run-id`。`lesson test` 的两份证据分别用 `EVALUATION_ID:RUN_ID`。

用 `report ID` 查看通过率，加 `--json` 获取结构化结果。任务只统计有明确结论的必选验收项，Skill 统计有结论的触发探针。可选项仍显示在明细中。分母为零时显示 `N/A`，JSON 返回 `null`。用 `suite results ID --failed` 定位失败或执行出错的用例。证据不足的行不能用于 `suite diff`。

回归集的最低会话数覆盖首个可执行用例的一次完整执行，包括成对试跑和必要评阅。预计值还包括后续用例、重复执行和评阅重试。低于最低值时计划失败。只低于预计值时会提示 `INSUFFICIENT_BUDGET`，可能只能完成部分任务。`--jsonl` 的最后一行给出匹配数、返回数和完整性。缺少末行意味着输出中断。

## 选择改进模式

只想精简指令时，用 Suggest。它默认把提案交给当前对话，无需 Case 或执行模型。下面的 Codex 选项只指定工作区的指令布局。用 `--correction FILE` 或 `--task TASK_ID` 指定允许读取的纠正材料或任务。要用独立会话，指定 `--improver-model MODEL`。

```sh
wombat improve "Simplify repeated instructions" AGENTS.md --agent codex --json
```

修改子目录指令时，从项目根目录运行，指定 `docs/AGENTS.md`。相对链接以引用它的文件所在目录为准，可以指向项目内的其他目录。提交前若必需的引用文件有变化，请重新提案。

仅针对 Hook、Skill 等配套文件运行 Suggest 时，若依赖缺口只影响只读入口，Wombat 在 `data.preview.editScope.gaps` 中标记 `CONTEXT_DEPENDENCY`，仍可生成建议。若编辑目标也需要该依赖，Wombat 会停止。只读入口的依赖过多时，Suggest 会提示检查范围受限，单独核验配套文件。配套文件自身超限或依赖该入口时仍会停止。用 `--json` 查看 `data.dependency` 中的来源、可定位的行号、允许显示的依赖路径和原因。恢复文件或修正引用后重新规划。Quick 和 Full 仍需核验完整的试跑依赖。

每次读取 `data.handoff.inputPath` 中的新任务。按 `data.handoff.contractPath` 读取角色指令。仅当当前上下文保留了与 `data.handoff.contractSha256` 匹配的完整指令时，才可跳过重读指令。切换会话或压缩后无法确认时重新读取。先打开任务和当前 Harness 的索引，再按需读取证据。索引中的 `file` 相对于 `evidence/`。提交后查看 `data.attempts` 中的依据和复查方法。修订未经行为验证，工作区保持原样。

有可重复执行的 Case 时，`wombat improve` 默认使用 Quick，对照一次原版和候选。用 `data.observations` 查看确定性检查的变化。未评阅的质量项保持未确认。指定 `--mode full`，或省略模式并指定 `--steps` 或 `--strategy`，会进入 Full，试跑两个方向，再组合、独立试跑并回选交付物。三种模式都不会自动应用修订。

用 `wombat report EXPLORATION_ID --usage --json` 查看本次探索的 `data.usage.tokens`。按角色查看 `roles`，用 `total.uncached` 和 `total.cacheHitRate` 比较未缓存输入和命中率。命中率按输入 Token 加权。缺少计数时省略相应指标，输入为零时省略命中率。实际重试逐次计入，已复用的基线和候选不重复计入。`currentSessionCalls` 单列当前对话提交次数，宿主用量未知。评测和 Suite 报告在 `data.usage.execution` 和 `data.usage.overhead` 下分别列出执行与评阅用量。

```sh
wombat improve "Cite sources" --mode quick --case CASE_ID --agent codex --model MODEL
wombat improve "Cite sources" --mode full --reuse EXPLORATION_ID --case CASE_ID --agent codex --model MODEL
wombat improve "Cite sources" AGENTS.md .agents/skills/monthly/SKILL.md .agents/skills/monthly/scripts/check.py --mode full --case CASE_ID --agent codex --model MODEL
```

Suggest、Quick 和 Full 接受相同的文件，顺序不限。在目标后列出允许修改或新建的项目相对路径。只改脚本时，只列脚本的路径。未列出的 Case 入口和依赖保持只读。包含入口在内，一组最多八个文件。脚本出现在试跑目录中不能证明它执行过。

省略路径时，Wombat 按 Agent 布局自主发现并建议文件。如需先核对完整计划，用 `--save-plan` 查看每个文件的操作、理由、组件、试跑限制，以及只读依赖和预算。若有歧义或想调整清单，列出明确路径重新规划。恢复和升级模式沿用原范围。

升级模式时，用上一次完成后的 `data.explorationId` 新建关联探索。也可用 `--baseline-file FILE` 单独指定包含完整基线引用的 JSON 文件。Wombat 核验条件和原件，只计新增会话。省略复用参数会重新执行。

Suggest 和 Quick 可用 `--direction invariant` 指定工作流程，或用 `--direction domain-specific` 指定领域做法。要直接试跑 Suggest 的修订，提案时用 `--preserve` 指定与 Case 一致的保留项，并保持目标、方向、绑定和授权材料一致。给提案方的证据变化时，Wombat 会重新提案。

## 从已保存的任务开始

先试 `wombat eval 月报 --agent codex --model MODEL`，把 `MODEL` 换成执行模型。也可用 `--case CASE_ID` 精确选择任务，或用 `--suite SUITE_ID` 选择回归集。若任务名匹配多项，按提示选择。

```sh
wombat improve "Cite sources in the monthly report" --case CASE_ID --agent codex --model MODEL --domain office --category doc-ops --strategy sequential --steps 1
wombat status ID
```

Harness² 默认使用通用提示词（`general`）。用 `--domain code|web|office` 选择内置领域，可加 `--category doc-ops` 等[类别](../decisions/proposed/architecture/2026-12-13-harness-improvement-loop.md)。未知领域会报错。类别未匹配时只用该领域的基础提示词。继续运行时沿用原计划。

可用 `--improver-model` 和 `--reviewer-model` 分别指定提案和评阅模型。用运行 ID 查询进度。加 `--json` 可查看结构化摘要和下一步。

**为执行方和改进方分别选择 Agent 与模型**

先用 `wombat agents` 查看各产品的可用状态与能力，再用 `wombat models --agent codex` 查询模型 ID、推理强度和 Fast 支持情况。`unknown` 表示尚未确认。查询不会试跑任务。请将示例中的模型 ID 换成本机可用的型号。

先用 `wombat agents --json` 查看安装和登录状态。支持登录探测的 Agent 会返回 `login`。原生账号为 `signed_in` 或 `signed_out`，显式配置为 `api_key` 或 `gateway`，无法确认时为 `unknown`。再用 `wombat models --agent dsh` 或 `wombat models --agent codex` 查询模型。只有实际调用成功才能确认该模型可用。

在 macOS 上登录 DeepSeek Harness 桌面应用后，可选 `deepseek-account/deepseek-flash`。如需使用受信本机网关，将 `WOMBAT_DSH_MODEL_GATEWAY` 设为网关地址，例如 `http://127.0.0.1:8080`，再选 `deepseek-official/deepseek-flash`。网关需提供 `/models`，声明 `api_capabilities.anthropic_messages`，并代理 `/v1/messages`。DSH 保留原生文件工具和 Bash，禁用网页工具。改进和评阅请另选支持只读会话的 Agent。

Codex 优先使用 `CODEX_API_KEY` 或 `OPENAI_API_KEY`。未配置密钥时，Wombat 可通过 macOS 上签名验证通过的 ChatGPT 桌面版 Codex 使用文件保存的 ChatGPT 登录。临时只读引用仅用于原生服务初始化，在发送任务前解除。不要手动链接登录文件。

Antigravity 通过本机 `agy`（或 `WOMBAT_ANTIGRAVITY_BIN`）运行，支持 `wombat diagnose --agent antigravity`、`wombat models --agent antigravity`、隔离试跑和只读评审会话。隔离会话优先使用 `WOMBAT_ANTIGRAVITY_MODEL_GATEWAY` 或 `GEMINI_API_KEY`，始终启用 `--sandbox` 与独立 `--settings`，不使用 `--dangerously-skip-permissions`。

使用 `compare` 和 `case save` 时，每个必需工具用一次 `--requires`，例如 `--requires python3 --requires pdftotext`。定义文件中写 `requires: [python3, pdftotext]`。仅添加 PDF 输入不要求安装 Poppler。Local 只检查、挂载已声明的工具，并将其计入环境指纹。缺少必需工具时，相关任务或 Case 会在调用任务模型前阻塞。请检查路径和执行权限。必需工具或权限变化后，重新建计划并跑基线。

在 macOS 上，Local 从 `/opt/homebrew/bin` 和 `/usr/local/bin` 查找已声明的 `python`、`python3`、`pdftotext` 或 `pdfinfo`。查找 Python 时还会检查 `~/.local/share/uv/python`。如需指定路径，在启动 Wombat 的进程中设置 `WOMBAT_TOOLS`，例如 `{"python3":"/opt/homebrew/bin/python3.12"}`。仅设置路径不会授予使用权限。必需工具的路径覆盖无效时，执行会阻塞。任务命令默认断网，写入范围限于试跑副本和专用临时目录。

```sh
wombat improve "Cite sources in the monthly report" --mode full --case CASE_ID --agent codex \
  --model EXECUTOR --executor-effort medium --executor-fast \
  --improver-agent codex --improver-model IMPROVER --improver-effort high --improver-fast \
  --reviewer-agent codex --reviewer-model REVIEWER --reviewer-effort medium
```

执行方决定使用哪种 Harness 布局。示例为执行方和改进方开启 Fast，评阅方单独设置。未指定的角色沿用执行配置。切换 Agent 时须指定该产品的模型。切换 Agent 或模型后，未指定的强度和速度回到新模型的默认值。要加速评阅，加 `--reviewer-speed fast`。若无法确认选项，请核对对应角色后重新规划。使用 `--improver-agent current` 时省略其他改进方选项。单独运行 `wombat eval` 无需改进方。

脚本可运行 `wombat agents --json` 和 `wombat models --agent codex --json`。恢复时沿用已冻结的角色和设置。

使用当前对话时，按交接文件中的引用读取角色指令和证据，把答复写入项目外的 JSON 文件。将 `next.arguments` 中的 `RESULT.json` 换成该文件的路径。用 `wombat` 执行 `next.action` 和参数数组，保留返回的所有参数。不要把文本拼成 Shell 命令。再用 `status ID --json` 查看下一步。

Full 在回选后直接返回交付物。终端列出文件名和归档位置。用 `wombat status ID --json` 查看 `data.selection.artifacts`。其中 `path` 是任务要求的文件名，`storedPath` 是本地只读副本的位置。

要检查回归集，单独运行 `wombat eval --suite SUITE_ID --agent codex --model MODEL --repetitions 3`。可选 1、3 或 5 次。回归结果不改变已交付的文件。

在另一个终端用 `wombat status ID` 核对运行，再按需要选择操作。

| 命令 | 对正在执行的调用有什么影响 | 可以继续吗 |
|---|---|---|
| `wombat pause ID` | 等当前调用完成，在下一次派发前暂停 | 可以 |
| `wombat cancel ID` | 立即请求中断在途调用，保留已完成的结果 | 可以 |
| `wombat stop ID` | 结束正在运行或已暂停的任务，保留已有结果 | 不可以 |

再次查询状态，确认操作已生效。要继续暂停的运行，执行 `wombat resume ID`。已用会话和时间仍计入预算。

Agent 需要分段执行时，用 `wombat resume ID --step-budget-ms 150000 --json` 将一次请求限制在 150 秒内。只有 `status` 为 `in_progress`、`next.operation` 为 `resume` 且返回了 `next.continueToken`，才用 `wombat resume ID --continue TOKEN --step-budget-ms 150000 --json` 自动续接。正在执行时只查进度。时间片连一次调用和清理都容纳不下时，增大时限后手动恢复。普通终端省略 `--json` 时会自动续接。

## 在本机检查工作区

用 `wombat diagnose` 查看项目、工作目录、宿主和发现的指令、Skill 等资产。可重复指定 `--skill-root`、`--agent` 和 `--rule`。检查来源不能证明实际加载或执行。即使没有问题，也能在 `data.environment` 查看概览。用 `wombat report D_REF --html` 导出本地只读快照。无法导出时，用 `wombat diagnose issues D_REF` 查看已保存的结果。

默认只做静态检查。`data.check` 保留静态检查结果，`data.diagnosisId` 定位本次报告。按严重性和受影响任务数查看前三个问题。用 `diagnose issues` 和返回的 `--cursor` 继续查询。详情只读取保存的证据。 旧 Rules 插件的检查 ID 已失效。查询或修复前，请重新运行诊断。

Codex 能从结构化嵌套结果中区分外层成功和内部命令失败。在 `data.history.tasks` 中分别查看调用数 `calls`、已知结果数 `knownResults`、是否具备分析条件 `eligible` 和已归因数 `attributed`。任务结束后仍可查看过程中的失败。失败后查询状态只算后续操作，不能证明重试成功。`turnTokens` 统计本轮可观察的用量。问题消耗只计有独立用量证据的失败步骤。

选择历史后，首页的 `data.priority` 最多给出一个优先项。状态为 `selected` 时，按 `focus.issueId` 查看代表证据。若 `verifyFirst` 为真，先复测，暂不改项目。`none` 表示已核对的任务中没有优先改进项，`insufficient` 表示证据不足，`no_history` 表示没有可供判断的已结束任务。切换测试入口后成功只能提示你对照两个入口的覆盖范围。

`data.overview` 分列检查发现、待复核项和其他执行记录。用 `wombat diagnose issues <id>` 回查首页折叠的记录。待复核项可能只涉及一次交付。例如，整体验证失败后局部复测通过，需要对照原答复和当前交付规范。重复读取、宿主报错或切换命令本身不足以支持修改工作区。

用 `--model` 深查时，模型可按需查阅与任务相关的指令、Skill、Hook、工作流脚本和指引。`data.history.tasks[].inspections` 记录核对过的实现和判断。`data.priority.focus.kind` 为 `investigate` 时，用 `wombat diagnose show <ref>` 查看建议改动和要保留的行为。先用原任务和对照任务复测。当前实现无法证明历史任务用了同一版本。

用 `diagnose show` 查看步骤、当前配置线索、排查建议和验证方法。当前配置不能证明历史使用情况。匹配的 npm 生命周期记录可以佐证当时的脚本片段。不同目标的任务可以出现相同现象，不能据此认定共同根因或推算发生率。`analysis.skipped` 列出缺少有效证据的记录，`analysis.uncovered` 列出未完成复核的记录。即使所有调用结果已知，仍会单列模型上下文和独立验收的证据缺口。

当前 Agent 可以解释可见证据。获准后用 `wombat diagnose review ID --agent AGENT --execution HASH --delegate --json`，为各角色委派独立只读子 Agent。保留原参数，加 `--reply FILE` 交回答复。无法委派时保留待办。返回的 `diagnosisId` 指向另存的复核报告。用 `wombat eval review` 复查对照，`wombat reflection create --current` 由当前 Agent 复盘。

已登记的指令修订见 `wombat trial --help`。用 `wombat trial preview --plan FILE --json` 预览。`once` 只核对原任务，`reuse` 加入受保护的相邻任务，可选的第三项范围外任务须指定 `forbiddenCommands`。`start` 绑定预览哈希，只有获准后持当前票据执行 `next` 才启动会话。中断先查 `status`。用 `find` 按目标或路径找回记录，用 `wombat report` 重开。应用和撤销分别授权。

历史诊断先在本机比较任务，不消耗模型会话。`analysis.shortlist` 列出参与比较的独立任务数、有线索的任务数和最多三个优先调查项。每项附入选理由、步骤和可用的实现路径。相似线索的任务数不能证明共同原因。宿主委派用 `analysis.reviewed` 核对已复核记录，模型分析用 `analysis.investigations` 查看实际调查及停止原因。

选定历史后，查看 `data.behavior` 中可核对的明确要求。按独立任务统计，未知项单列。命令退出成功不能证明最终交付符合要求。纠正数只包括能关联原要求的明确提醒。失败步骤的用量和耗时仅表示已观察的开销。

要复查写入后的表现，在已选择 `--history` 或 `--source-ref` 的诊断中加 `--receipt RECEIPT_ID`。Wombat 会核对当前项目的写入回执和文件。查看 `data.behavior.followUp`。只有写入后、要求可比且有实际使用相同版本证据的任务才能计入。旧回执缺少写入时间、未确认版本或目标无法匹配时，不能判断是否复发。

使用 `--history` 和 `--model` 时，默认按本地入选顺序调查。没有任务入选时不启动模型。手选 `--source-ref` 时默认逐条调查。显式指定 `--mode full` 可直接逐条调查。显式指定 `--mode selective` 时，先保留入选任务的调查机会，再按剩余会话用模型补筛，每批最多 32 条执行。成功任务也可入选。缺少可核实结果、效果和验收判定时跳过。

每次调查复用一个只读 Codex 线程，默认最多 6 轮，含最终答复。`--max-turns` 最多设为 20。提供方不支持续轮时，在请求补证时停止。整次分析默认限时 90 秒。可选的 `--max-tokens` 和 `--task-tokens` 分别限制总体和单次调查。已报告用量达到阈值或无法计量时停止相应的后续调用，单轮可能超过阈值。查看 `analysis.investigations` 核对轮次、证据读取和停止原因。

查看历史时，选择一个 Agent。用 `--history 30d` 读取过去 30 天内结束的任务，或重复指定 `--source-ref` 选择该 Agent 记录目录下的文件。两者互斥。`#1` 只选择第一个片段。Claude Code 片段及缺少可靠结束时间的 DSH 记录不计入完整任务。先核对排除项和证据缺口。只有显式指定 `--model MODEL` 才会向只读会话发送筛选后的步骤和结果。默认只允许 1 次会话。用 `--sessions` 设置上限，最多允许 100 次会话。用 `--dry-run` 查看上限，无需读取历史。

Claude Code 只支持手选记录。同一会话中，时间窗只统计边界明确的已结束任务。`EXPECTATION_UNCONFIRMED` 表示有调用失败，但无法确认它与用户要求的关系。先看 `data.history.tasks` 中的 `unconfirmedFailures` 和 `data.history.excluded`，再判断覆盖范围。

查看已完成的试验时，选择原项目和 Agent，从评估结果复制各项 ID，传入 `--source-ref trial:EVALUATION_ID:RUN_ID:TRIAL_ID:ASSESSMENT_ID`。试验与历史任务分开计数。用 `diagnose show DIAGNOSIS_ID:FLAW_ID` 查看共同原因的已存证据。

`draft` 复核来源并预览用例。原材料变化时，重新选择证据。预览不保存用例。静态复查无法证明行为问题已经解决。用 `--from-issue` 选择行为证据时需指定目标、文件和模式。Quick 和 Full 还需单独提供用例和执行模型。

```sh
wombat diagnose --agent codex --history 30d
wombat diagnose --agent codex --source-ref 'session.jsonl#1'
wombat diagnose issues DIAGNOSIS_ID
wombat diagnose show DIAGNOSIS_ID:ISSUE_ID
wombat diagnose draft DIAGNOSIS_ID:ISSUE_ID
wombat improve "Verify changes" AGENTS.md --from-issue DIAGNOSIS_ID:ISSUE_ID --mode suggest --agent codex
wombat diagnose --project . --skill-root skills --agent codex --json
wombat diagnose findings --check-id CHECK_ID --status issue --json
wombat view CHECK_ID:FINDING_ID
wombat improve --from CHECK_ID:FINDING_ID
wombat diagnose recheck --check-id CHECK_ID --finding-id FINDING_ID --json
```

`diagnose findings` 读取已有结果，`diagnose recheck` 会重新检查。结果中出现 `unconfirmed`、未覆盖的范围或截断时，先核对证据和报告。缺少问题记录不能证明所有配置均已生效。

## 审阅、应用和撤销

有候选时直接审阅。要手工提出新修订，用 `change propose` 提供完整文件和原文件的 SHA-256。新文件使用 `--expected-sha256 absent`。下列示例中的标识和版本来自上一步结果。

```sh
wombat change propose --path AGENTS.md --expected-sha256 SHA256 --content-file next.md --goal "Cite the ledger" --json
wombat change review --change-id CHANGE_ID --revision REVISION --json
wombat apply CHANGE_ID --revision REVISION --activation-version VERSION
wombat change recheck --receipt-id RECEIPT_ID --json
wombat undo RECEIPT_ID
```

只有明确执行应用或撤销命令才会写回项目。可试跑的探索修订还需指定 `--evaluation ID --run RUN_ID --assessment ID`。应用前用 `change review` 核对修订和激活版本。遇到 `CHANGE_CONFLICT` 时重新审阅差异与依赖。

在 macOS 上用 Quick 或 Full 试跑时，在目标后列出允许修改的组件路径。用 `sub_agents/checker/AGENT.md` 定义子 Agent，在常驻指令中说明何时委派并等待结果。

- Codex 支持 `.codex/hooks.json` 同步命令 Hook，也可用 `.codex/agents/checker.toml` 定义角色。
- DSH 试跑使用 Wombat 声明文件 `.dsh/hooks.json`。仅支持同步 `PostToolUse` 命令，`matcher` 可写工具名（如 `Bash`）或 `*`。命令从标准输入读取事件 JSON，通过标准输出提供反馈。角色文件的 YAML 前言须有 `description`，可带同名 `name`。指定调用 `delegate_checker` 并在 `prompt` 中给出完整任务。该工具等子 Agent 完成后返回。单独启动 DSH 不会自动装配这两个文件。

查看试跑的 `trace.harness.companions`。改动的会话组件缺少完成证据时，试跑以 `COMPONENT_UNCONFIRMED` 失败。检查事件匹配条件和角色名后重试。

若 `change review` 列出 `unverifiedPaths`，说明整组无法试跑。审阅完整差异，特别是 Hook 可能在后续会话执行的命令。只有这种情况可在 `change apply` 时用 `--reviewed-tree-sha256 HASH` 接受整组改动，`HASH` 取自审阅结果的 `treeSha256`。保存回执，用 `wombat undo RECEIPT_ID` 撤销。

## 读取详情与管理记录

用子命令的 `--help` 查看允许的输入。常用任务命令用 `--json` 返回摘要和 `data`。下列详情命令可直接返回完整记录。单次输出上限为 2 MiB。需要更多证据时优先按标识筛选。

```sh
wombat case search --tag monthly --json
wombat case inspect --case-id CASE_ID --json
wombat case update --case-id CASE_ID --revision REVISION --title "Monthly sources"
wombat case refresh --case-id CASE_ID --revision REVISION
wombat case archive --case-id CASE_ID --revision REVISION
wombat suite status --suite-run-id SUITE_RUN_ID --json
wombat suite summarize --suite-run-id SUITE_RUN_ID --reduction all --json
wombat eval status --evaluation-id EVALUATION_ID --run-id RUN_ID --json
wombat report EVALUATION_ID --run RUN_ID --json
```

用 `suite summarize` 重新汇总已完成或已停止的配对评测。`mean` 计算每个用例多次执行的平均分，`all` 检查是否每次都通过。命令核验已保存的证据并返回新的 `suiteRunId`，不重跑任务，也不调用模型。缺少配对的用例仍为未确认。

每次修改前从最新记录读取修订号。`case refresh` 会更新材料快照，`case archive` 会将用例移出常规选择范围。`case export` 将指定修订原样写到 `--destination` 指定的新文件。

## 独立验证与复盘

用 `skill evaluate` 验证 Skill，区分自然触发、误触发与显式加载。`eval rescore` 对已有试跑证据重新评分，可能使用模型预算。`reflection review` 查看复盘。`lesson suspend` 暂停复用某一版经验。

```sh
wombat skill evaluate --help
wombat eval assessment --reference-file trial.json --json
wombat eval rescore --reference-file trial.json --json
wombat reflection review --reflection-id REFLECTION_ID --json
wombat lesson suspend --lesson-file lesson.json --reason "Changed workflow"
wombat explore status --baseline-file baseline.json --json
```

`trial.json` 和 `baseline.json` 只包含同一试跑的 `evaluationId`、`runId`、`trialId` 和 `assessmentId`。`lesson.json` 只包含 `lessonId` 和 `revision`。这些具名文件提供单项数据，不能选择操作或授予权限。`--content-file` 读取普通文本。

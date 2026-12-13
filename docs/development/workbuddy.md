# 用 WorkBuddy-Bench 验证 RSI

中文 | [English](workbuddy.en.md)

先看任务完成质量。每个有效配对的 `delta` 等于 Wombat 选出的交付物得分减去原始交付物得分。两侧的执行模型、推理强度、任务输入和评分规则相同。基线不添加指令。再看 `meanDelta`、满分率变化和退步数。回退时复用原交付物，差值为零。`newRevisionPairs` 为零时，没有测到新修订的效果。

默认的 `single-rsi` 评测单轮自动选版的实际结果，包括没有改动的任务。要验证[拒绝后的自动修订](../guides/cli.md)，在冻结计划时加入 `--group multi-rsi`。每个任务的上限从 1 轮、12 次会话、10 分钟增加到 2 轮、18 次会话、15 分钟。两组的单次试跑时限相同，最终评分都在选版封存后进行。分组报告质量和额外开销。

要单独测量首份指令的效果，用 `--set development --task <任务 ID> --group first-proposal`。在原始执行后，改进方只根据公开要求起草首份 `AGENTS.md`。Wombat 冻结该修订并从相同输入重新执行，随后为两侧评分。这个对照保留负差值，不参与自动选版组的均值。

## 离线预览

先核对 [WorkBuddy-Bench 的许可和数据来源](../decisions/REFERENCES.md)。在许可适用的环境中，将 Office v1.0 原始压缩包放到 `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz`。运行器在解压前校验 SHA-256。实验数据、原始回复和交付物保存在这个缓存目录下，请勿提交。

```sh
corepack pnpm build
corepack pnpm benchmark:workbuddy -- plan --suite office --agent codex --model gpt-6.1-terra --effort medium
```

预览默认从开发集选三个任务。检查任务、预算和两组模型配置。`--effort low,medium,high` 为每档生成独立计划。用 `--config <文件>` 传入[决策中的 YAML 配置](../decisions/proposed/process/2026-12-12-workbuddy-benchmark.md)。用 `--model`、`--effort` 指定执行方，用 `--improver-model`、`--improver-effort` 指定改进方。改进方默认用 Codex 的 `gpt-6.1-terra` 和 `high`。预览状态 `preview` 无法启动试跑。

加上 `--speed fast`，让各个 Codex 角色使用 Fast 模式。线程回执必须确认服务档位为 `priority`，否则停止该组对照。运行器无法设置当前对话的速度。

## 在 macOS 上试跑开发任务

将 `--suite office`、`--suite code` 或 `--suite web` 与 `--set development` 一起使用，按类别抽取各场景的一半任务，分别为 25、40、35 项。把对应的 v1.0 压缩包放进同一缓存目录。Code 和 Web 仅支持本机 Codex 角色。Code 使用上游规则脚本，本机 Python 环境缺少任务仓库依赖时单列为未评分。

Web 选版后，以改进方的模型配置启动独立只读会话。评审只看公开任务和已封存的文件，对需求覆盖、正确性、边界情况、易用性和集成情况各打 0～2 分。每项都要引用文件中可核对的原文。总分除以 10 得到静态开发参考分，必须与 WorkBuddy 成绩分列。它无法确认实际渲染和浏览器交互。

使用已登录的 Codex、Python 3.12 和系统的 `sandbox-exec`。首次运行时在仓库外准备专用环境。执行方在临时工作区中使用受限的本机工具，Agent 沿用本机登录和全局指令。评分器在禁网沙箱中运行，路径映射到临时副本。此模式只用于开发，不能与容器成绩混算。

```sh
VENV="$HOME/.cache/wombat/workbuddy/office-venv"
python3.12 -m venv "$VENV"
"$VENV/bin/python" -m pip install pytest==8.3.4 PyYAML==6.0.2 pymupdf==1.25.5 openpyxl==3.1.5 pandas==2.2.3 Pillow==11.2.1 beautifulsoup4==4.13.4 pdfplumber==0.11.6 python-docx==1.1.2 python-pptx==1.0.2
corepack pnpm benchmark:workbuddy -- plan --runtime local --agent codex --model gpt-6.1-terra --effort medium --improver-model gpt-6.3-astra --improver-effort high --speed fast
```

Office 和 Web 共用 `office-venv`。如需在 Office 执行时读取 PDF，可以在同级的 `pdf-tools/bin` 下放置可独立运行的 `pdftotext` 和相关文件。运行器校验该目录内的文件指纹，不接受符号链接。

Code 使用同级的 `code-venv`。用 `python3.12 -m venv "$HOME/.cache/wombat/workbuddy/code-venv"` 创建环境，再按任务仓库声明的版本安装测试依赖。切换 Python 包后重新冻结。若多个任务依赖的版本不兼容，分开执行单项验证。

如需单项验证，在计划命令中添加 `--set development --task <任务 ID>`。用 `--improver current` 代替两个改进模型参数，即可让当前对话承担内部评阅与提案。此模式不自动读取对话，不推断模型、档位或 Token 数。仅在未接触该任务评分材料的对话中使用。

运行遇到 `awaiting review` 时，让当前对话读取下方命令返回的公开材料，按 `contract` 生成 JSON 结果并回填。将 `KEY` 设为当前请求的 `key`，输入只包含结果值。逐次处理后续请求。已验证的调用会自动复用。将临时结果文件保存在仓库外。

```sh
corepack pnpm benchmark:workbuddy -- review --plan "$PLAN"
corepack pnpm benchmark:workbuddy -- resume --plan "$PLAN" --answer "$KEY" < result.json
```

## 在 Docker 中评测

将 `WORKBUDDY_SOURCE` 指向已核验的干净上游源码目录。准备专用 Docker 内部网络，将名称赋给 `NETWORK`。只允许访问提供 Responses API 的受信网关 `http://gateway:8080/v1`。由网关管理凭据，关闭网页搜索和通用代理转发。确认服务允许处理任务数据。镜像和挂载目录中不能含有凭据、个人配置或额外的任务材料。

```sh
docker build --build-context workbuddy="$WORKBUDDY_SOURCE" -t wombat-office benchmarks/workbuddy
corepack pnpm benchmark:workbuddy -- doctor --agent codex --model gpt-6.1-terra --effort medium --image wombat-office --network "$NETWORK"
corepack pnpm benchmark:workbuddy -- plan --agent codex --model gpt-6.1-terra --effort medium --image wombat-office --network "$NETWORK"
```

`doctor` 检查镜像、网络、Agent 模型列表和临时线程参数，不提交推理请求。`plan` 复查后返回 `frozen` 和指纹。模型缺失、档位不支持或回执不一致时，检查目标环境。更改镜像、网络、代码或配置后重新冻结。

## 执行与恢复

将 `PLAN` 设为返回的指纹。执行会消耗模型额度。先检查三项开发任务，再用 `--set development` 或 `--set holdout` 建立更大的计划。留出集按三种顺序分别执行 25 项任务。

```sh
corepack pnpm benchmark:workbuddy -- run --plan "$PLAN" --jobs 4
corepack pnpm benchmark:workbuddy -- report --plan "$PLAN"
```

`run` 和 `resume` 接受 `--jobs 1` 至 `--jobs 8`，默认单路。不同任务使用各自的引擎数据目录。同一任务内仍按顺序执行、选版和评分。由当前对话评阅时只能用单路。

中断后用 `corepack pnpm benchmark:workbuddy -- resume --plan "$PLAN"`。运行器按输入复用已记录的调用。评分失败后，恢复时只重评已封存且缺分的交付物，每份最多评分两次。回复当前评阅不会重试其他任务的评分。离线报告按任务列出两侧分数、回退原因和各角色的消耗。零分参与平均，缺失评分单列。检查 `paired` 和 `planned` 后再解释均值。

用 `summary.scoring` 核对内部评阅方（`internal`）、最终评分配置（`external`）和各内部角色的调用数（`roleCalls`）。`unknown` 表示该次调用没有角色记录。模型和推理强度的实际回执见每项的 `evidence`。内部评阅和提案共用改进方的配置，各自在独立会话中运行。

用 `proposals`、`candidateExecutions` 和 `adopted` 区分生成、执行和采用的候选数。`repairExecutions` 统计执行了第二轮候选的任务数，`repairAdoptions` 统计其中采用新版本的任务数。查看 `selection.candidates` 中的 `round`、`reason`、`criteria` 和 `trial`，核对每轮的判定和交付物指纹。`newRevisionMeanDelta` 只统计实际换版的有效对照。等待当前对话回复时保留原试跑，`waitMs` 单列等待时间，无法观测的模型耗时显示为 `null`。

## 结果边界

执行方在隔离工作区中处理公开材料。改进方从 `evidence/trial-index.json` 查找原始输入、完整交付物和执行轨迹，可按需读取命令及输出。当前对话用 `review` 返回的 `evidenceDirectory` 定位该目录。引用必须能在本次试跑的文件、单元格文本、命令或输出中逐字核对。仅引用命令原文不能判定通过。若依据命令输出判定通过，Agent 必须确认退出码为零。

评阅方分别检查目标缺陷和原有行为。候选必须修复已确认的问题并保留基线已验证的行为。对于指定的 JSON 和 YAML 交付物，运行器检查含两条及以上记录的表是否保留共有字段，允许新增字段、调整行序和修改数值。Code 还会对两次执行都新生成的 JSON 报告核对顶层和下一层的具名字段。提案方会收到冻结的验收条件和保留原有字段名的要求。

首次评阅候选时就通过 `evidence/prior-index.json` 读取基线交付物，按业务标识对齐记录，并依照任务的舍入规则和容差核对数值。当基线交付物有可读文本时，判定保留或退步都要从同名文件中分别引用基线原文（`beforeQuote`）和候选原文（`quote`）。引用表格单元格时，复制完整的“地址=值”一行。编号列表只保留了前几个编号时，可以据此核对哪些编号丢失。原有缺陷记入 `gap`。判定退步需要指出候选新增的损失，单纯换行号不能证明数值精度下降。必选项未确认时不能采用。

可检索的文本包括表格单元格、文档正文、幻灯片文字和演讲备注。原始文件仍可按需读取。文本无法证明视觉布局正确。

评阅方可以复核一次缺失的证据。若基线质量判为通过但有待核实的疑点，或评阅发现原有行为受损，引擎会要求复查。只有证据支持的缺陷才能发起通用提案。仍缺证据时会标记 `INSUFFICIENT_EVIDENCE`，评阅无效时标记 `REVIEW_UNAVAILABLE`。没有用户纠正时只生成通用提案。未选出合格修订时复用基线。Office 和 Code 在封存选版后由断网进程运行上游规则脚本。报告中的 `mode: rule` 为规则原分。Office 未合并上游可选的模型分。Code 的 pytest 任务按测试通过率计分。此时 `llm: false` 表示最终评分未调用模型。

本地开发中如需修复评分器，用 `corepack pnpm benchmark:workbuddy -- rescore --plan "$PLAN"` 在新指纹下只重评封存文件。运行器把当前 Python 依赖指纹记入 `graderRevision`，保留原计划的执行环境。其他运行环境变化会阻止重评。材料检查失败的任务保留为未评分，命令以非零状态退出。用新指纹读取报告。

Docker 试跑采用统一的 Office 镜像。需要额外 MCP 环境的任务保留在分母中并标为未评分。Office 和 Web 快照上限为 2,048 个普通文件、16 MiB。Code 上限为 8,192 个普通文件、64 MiB，允许保留原始压缩包中指向仓库内现有文件或目录的相对链接。新增或修改链接、超限都会使执行失败。真实容器和服务的验证要求见[实验决策](../decisions/proposed/process/2026-12-12-workbuddy-benchmark.md)。

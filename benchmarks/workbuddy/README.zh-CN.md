# WorkBuddy-Bench 本机开发验证

[English](README.md) | 中文

本机流程用三个 Office 开发任务检查 Harness² 的交付质量。Wombat 通过公开 CLI 返回最初试跑和回选结果。两侧交付物都由 WorkBuddy 按相同规则和模型评审标准打分。结果只反映这次交付。正式验收条件见[评测决策](../../docs/decisions/proposed/process/2026-12-17-workbuddy-benchmark.md)。

改进方使用 Harness² 内置的 `office` 领域和每题 `task.toml` 公开的 `metadata.category`。三题使用同一改进目标。评分细则仅在交付后由 WorkBuddy 读取。

## 准备环境

使用 macOS、Python 3.12、系统 `sandbox-exec` 和 Codex CLI。评分依赖 pytest 8.3.4 与 PyYAML 6.0.2。激活评分虚拟环境。使用受管安装的 Wombat，或运行 `corepack pnpm build`，将 `WOMBAT_BENCH_CLI` 设为 `dist/wombat.js` 的绝对路径。安装可信的 Poppler。如果 PATH 中没有 `pdftotext`，将 `WOMBAT_BENCH_PDFTOTEXT` 设为其可执行文件的绝对路径。DSH 和 Codex 会话都绑定 Python 3 和 `pdftotext` 的路径与可执行文件哈希。

将 Office v1.0 原始压缩包放在 `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz`，或在每次调用时传入 `--archive`。入口核验固定的 SHA-256。只在仓库外的私有目录保存输入、执行轨迹、交付物和评分。请勿将凭据放入任务目录或提交运行数据。

在 macOS 上登录 DeepSeek Harness 桌面应用。默认使用 `deepseek-account/deepseek-flash`。显式设置 `WOMBAT_DSH_MODEL_GATEWAY` 时使用 `deepseek-official/deepseek-flash`。同一次实验固定使用一条线路。按 [CLI 指南](../../docs/guides/cli.md) 配置后，运行 `wombat models --agent dsh` 核对模型列表。DSH 通过原生 Bash 在断网沙箱内调用 `python3` 和 `pdftotext`。如果同一目录还有 `pdfinfo`，入口也会为 DSH 配置它。

单独做 Codex 对照时，新建实验目录，每个阶段都加 `--executor codex`。执行使用 GPT-6.1 Terra 中，启用 Fast。两种配置的改进和内部评阅均使用独立的 Codex 会话，选择 GPT-6.3 Astra 高，启用 Fast。先用 `wombat agents --json` 确认登录状态。入口优先使用 ChatGPT 桌面版的原生 Codex，支持文件保存的 ChatGPT 登录。其他原生 Codex 需通过 `CODEX_API_KEY` 或 `OPENAI_API_KEY` 提供密钥。不要使用登录包装脚本或手动链接登录文件。

## 配置外部评审

用 Git 和 uv 在仓库外准备固定版本的 WorkBuddy-Bench。已有对应源码和虚拟环境时，只需设置 `WOMBAT_WORKBUDDY_HOME`。评分入口核对框架源码，再用该目录下的 `.venv/bin/python` 运行 Office 原版评审器。

```sh
export WOMBAT_WORKBUDDY_HOME="$HOME/.cache/wombat/workbuddy/workbuddy-bench"
git clone https://github.com/Tencent/workbuddy-bench.git "$WOMBAT_WORKBUDDY_HOME"
git -C "$WOMBAT_WORKBUDDY_HOME" checkout --detach a4ef69ca0615a40b442c8f162361ab504b51bc4f
uv sync --project "$WOMBAT_WORKBUDDY_HOME" --frozen
```

默认由本机 Codex 评审，使用 GPT-6.3 Astra 高，启用 Fast。可用 `WOMBAT_BENCH_JUDGE_MODEL` 单独指定评审模型。每条标准启动一个临时只读会话。WorkBuddy 生成提示词，提供任务说明、规则得分、交付物证据和该条标准。评审会话不继承执行或改进对话。两侧共 62 条标准，重试和格式修复可能增加模型调用。

如需使用受信的 Chat Completions 网关，设置 `WOMBAT_BENCH_JUDGE=gateway`，并配置 `WORKBUDDY_VERIFIER_LLM_BASE_URL`、`WORKBUDDY_VERIFIER_LLM_MODEL` 和 `WORKBUDDY_VERIFIER_LLM_API_KEY`。网关将接收同样的评分材料。首次 `compare` 固定评审配置，密钥不写入实验记录。

## 执行与恢复

```sh
RUN=$(mktemp -d "$HOME/wombat-p0.XXXXXXXX")
export WOMBAT_DATA_HOME="$RUN/data"
corepack pnpm bench:workbuddy --run "$RUN" --stage improve
```

默认运行三题。用 `--task TASK` 分开执行同一组中的任务，整组结束后再评分。若只想评测家具翻新，在新目录首次执行 `improve` 时加上 `--only-task furniture-refinish-L3-016 --trial-timeout-ms 300000`。这会创建独立单题实验，每次试跑最多 300 秒。

`--trial-timeout-ms` 默认值为 180000，可设为 1000 至 300000 毫秒。基线、候选和组合采用相同上限。首次运行将任务范围和上限写入 `$RUN/experiment.json`。后续命令沿用这两项设置，若要更改，请新建实验目录。按相同条件重发时复用已完成步骤。

提案和组合的独立会话每次最多 300 秒，同时受探索剩余预算限制。遇到 `ROLE_TIMEOUT` 暂停时，重发 `--stage improve --task TASK`，从原分段继续，复用已完成的调用。

若以 `NO_DELIVERY` 结束，命令返回非零退出码。用 `--stage improve --task TASK --retry` 为该题另开一次尝试，原记录保留。已选出交付物的题目不能用此选项重试。

```sh
corepack pnpm bench:workbuddy --run "$RUN" --stage compare
corepack pnpm bench:workbuddy --run "$RUN" --stage report
```

实验内的所有探索结束后，`compare` 重新查询基线、回选和入选试跑，核对模型设置、Harness 加载证据和文件哈希。周报评分时分开保存原稿与提交稿，并向 Office 验证器传入封存的执行动作和最终回复。K 为 1 时只有一份组合交付物，直接采用。只要还有题目暂停，整组暂不评分。已结束但无交付物或指纹不符的题目缺分，其他有效配对仍可评分。

## 查看评分

Office 按通过条数占比计算模型分，再按每题 `judge.yaml` 的权重合分。模型分和合分各保留四位小数。家具翻新和检查通知的规则分占 70%，模型分占 30%。监测周报分别占 80% 和 20%。原版评审器将个别调用或格式错误记为该条未通过，`rubricErrors` 单列数量。整侧评审失败时不生成配对分数。修复后重发 `compare`，复用已完成的规则评分和整侧评审。

在 `$RUN/report.json` 查看 `meanBaseline`、`meanSelected` 和 `meanDeltaPoints`。每题的 `components` 列出两侧分项和权重。逐条判定与理由见 `$RUN/<task>/scores/<baseline|selected>/submission.json` 的 `llm.rubrics`。`report` 离线核对 XML、规则分、证据哈希与判定，复算合分和差值。缺题时不计算均值。

先看首次交付数 `firstPassDelivered` 和缺分原因 `missingReasons`。`attemptHistory` 逐次记录目录、重试来源、会话用量、已记录的试跑、角色调用和评分开销，含失败请求。重试后的提交记录在对应尝试目录下。并行调用耗时有重叠，未知 Token 数记为 `null`。评审失败仅记录错误类别，不保存原始网络报错。

CLI、评测工具或评审配置变化后需新建实验目录。运行 `python3 -B -m unittest discover -s benchmarks/workbuddy` 验证工具。原版评分集成测试需要默认路径下的 Office 压缩包和 `WOMBAT_WORKBUDDY_HOME`，仅使用本机模拟网关。

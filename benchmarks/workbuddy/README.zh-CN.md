# WorkBuddy-Bench 本机开发验证

[English](README.md) | 中文

本机流程用三个 Office 开发任务检查 Harness² 的交付质量。Wombat 通过公开 CLI 返回最初试跑和回选结果。两侧交付物都用固定的 WorkBuddy 规则评分。结果只反映这次交付。正式验收条件见[评测决策](../../docs/decisions/proposed/process/2026-12-17-workbuddy-benchmark.md)。

## 准备环境

使用 macOS、Python 3.12、系统 `sandbox-exec` 和 Codex CLI。评分依赖 pytest 8.3.4 与 PyYAML 6.0.2。激活评分虚拟环境。使用受管安装的 Wombat，或运行 `corepack pnpm build`，将 `WOMBAT_BENCH_CLI` 设为 `dist/wombat.js` 的绝对路径。安装可信的 Poppler。如果 PATH 中没有 `pdftotext`，将 `WOMBAT_BENCH_PDFTOTEXT` 设为其可执行文件的绝对路径。DSH 和 Codex 会话都绑定 Python 3 和 `pdftotext` 的路径与可执行文件哈希。

将 Office v1.0 原始压缩包放在 `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz`，或在每次调用时传入 `--archive`。入口核验固定的 SHA-256。只在仓库外的私有目录保存输入、执行轨迹、交付物和评分。请勿将凭据放入任务目录或提交运行数据。

默认由 DSH 使用 `deepseek-official/deepseek-flash` 执行任务。按 [CLI 指南](../../docs/guides/cli.md) 配置后，运行 `wombat models --agent dsh` 确认模型可用。DSH 通过原生 Bash 在断网沙箱内调用 `python3` 和 `pdftotext`。如果同一目录还有 `pdfinfo`，入口也会为 DSH 配置它。

单独做 Codex 对照时，新建实验目录，每个阶段都加 `--executor codex`。执行使用 GPT-6.1 Terra 中，启用 Fast。两种配置的改进和内部评阅均使用独立的 Codex 会话，选择 GPT-6.3 Astra 高，启用 Fast。使用 PATH 中的 macOS 原生 Codex 可执行文件。在运行环境中通过 `CODEX_API_KEY` 或 `OPENAI_API_KEY` 为获准的模型服务提供独立凭据。入口拒绝登录包装脚本和缺少凭据的执行请求。不要把个人登录文件链接到会话目录。模型可用性需另行确认。

## 执行与恢复

```sh
RUN=$(mktemp -d "$HOME/wombat-p0.XXXXXXXX")
export WOMBAT_DATA_HOME="$RUN/data"
corepack pnpm bench:workbuddy --run "$RUN" --stage improve
```

执行命令会直接运行所选范围内的试跑。可用 `--task` 选择单题。按相同条件重发时复用已完成步骤。条件变化或已终止的试跑需要新实验，保留原记录。

```sh
corepack pnpm bench:workbuddy --run "$RUN" --stage compare
corepack pnpm bench:workbuddy --run "$RUN" --stage report
```

三题完成回选后，`compare` 重新查询基线、回选和入选试跑，核对模型设置、Harness 加载证据和文件哈希。周报评分时分开保存原稿与提交稿，并向 Office 验证器传入封存的执行动作和最终回复。K 为 1 时只有一份组合交付物，直接采用。无交付物或指纹不符时停止，不补跑模型。

在 `$RUN/report.json` 查看 `meanBaseline`、`meanSelected` 和 `meanDeltaPoints`。缺题时不计算均值。入口交叉核验 XML 与两份评分记录，并复算逐题差值。CLI 或评测工具发生变化后需新建实验目录。运行 `python3 -B -m unittest discover -s benchmarks/workbuddy` 验证工具。

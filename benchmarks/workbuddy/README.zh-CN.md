# WorkBuddy-Bench 本机开发验证

[English](README.md) | 中文

本机流程用三个 Office 开发任务检查 Harness² 的交付质量。Wombat 通过公开 CLI 返回最初试跑和回选结果。两侧交付物都用固定的 WorkBuddy 规则评分。结果只反映这次交付。正式验收条件见[评测决策](../../docs/decisions/proposed/process/2026-12-17-workbuddy-benchmark.md)。

## 准备环境

使用 macOS、Python 3.12、系统 `sandbox-exec` 和 Codex CLI。评分依赖 pytest 8.3.4 与 PyYAML 6.0.2。运行 `corepack pnpm build`，将虚拟环境的 `bin` 和转发到 `node /绝对路径/dist/wombat.js "$@"` 的 `wombat` 启动脚本放在 PATH 前端。

将 Office v1.0 原始压缩包放在 `~/.cache/wombat/workbuddy/wb-bench-office-v1.0.tar.gz`，或在每次调用时传入 `--archive`。入口核验固定的 SHA-256。只在仓库外的私有目录保存输入、执行轨迹、交付物和评分。请勿将凭据放入任务目录或提交运行数据。

执行使用 GPT-6.1 Terra 中，改进和内部评阅使用 GPT-6.3 Astra 高，均启用 Fast。确认隔离的 Codex 进程可以使用获准的模型服务。普通终端的登录状态不能证明临时目录已登录。入口不读取登录文件，也不代替用户批准操作。

## 执行与恢复

```sh
RUN=$(mktemp -d "$HOME/wombat-p0.XXXXXXXX")
export WOMBAT_DATA_HOME="$RUN/data"
corepack pnpm bench:workbuddy --run "$RUN" --stage improve
```

遇到等待状态时，按输出的请求 ID 在终端运行 `wombat system approve ID`。核对范围，确认后重发原命令。保存用例、执行基线和开始改进分别需要确认。可用 `--task` 选择单题。按相同条件重发时复用已完成步骤。条件变化或已终止的试跑需要新实验，保留原记录。

```sh
corepack pnpm bench:workbuddy --run "$RUN" --stage compare
corepack pnpm bench:workbuddy --run "$RUN" --stage report
```

三题完成回选后，`compare` 核对试跑标识、模型和文件哈希，再用原始输入与各次交付物重建评分目录。K 为 1 时只有一份组合交付物，直接采用。无交付物或指纹不符时停止，不补跑模型。

在 `$RUN/report.json` 查看 `meanBaseline`、`meanSelected` 和 `meanDeltaPoints`。缺题时不计算均值。规则评分只使用交付文件，依赖轨迹、最终回复或原稿快照的检查可能失分。运行 `python3 -B -m unittest discover -s benchmarks/workbuddy` 验证工具。

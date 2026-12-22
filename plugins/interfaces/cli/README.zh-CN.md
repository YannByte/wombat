# CLI 入口

中文 | [English](README.md)

用 `compare`、`task`、`case`、`suite`、`lesson` 和 `report` 操作工作区。默认输出摘要，列表支持 `--jsonl`。试跑默认直接执行，预览用 `--dry-run`，中断后用 `resume` 继续。调用方负责授权，写回和撤销分别执行 `apply` 和 `undo`。见 [CLI 指南](../../../docs/guides/cli.md)和[模块指令](../../AGENTS.md)。

用 `wombat diagnose` 执行本机检查，可加 `--agent` 选择 Agent。加 `--json` 获取请求状态、摘要和 `data` 中的检查结果。

通过子命令的 `--help` 查看参数。脚本可用 `--json` 将结果输出到标准输出。每次输出上限为 2 MiB。文件参数只能提供指定字段的内容。

调用成功退出码为 0。输入无效或操作失败时退出码为 1。取消时退出码为 130。写入中断时，先核对改动的恢复状态再重试。

`system doctor` 检查 CLI 安装、PATH 和运行时。仅有警告时退出码为 2。`system update` 更新受管理的 CLI 安装。

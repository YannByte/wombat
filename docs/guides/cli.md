# Wombat 命令行

中文 | [English](cli.en.md)

## 比较 Harness 改动

运行 `wombat system api harness --output-schema --json` 查看生成契约。向 `wombat system call --json` 的标准输入提交一个包含 `method: "harness"` 和 `params` 的 JSON 对象。用 `plan` 选定工作区、任务文件和检查条件，审阅计划后执行 `run`。用 `status` 查看已有试跑。通过 `apply` 应用获准候选，用 `verify` 检查实际加载，用 `undo` 撤销获准的写入。

[插件指南](plugin.md)说明范围及审阅流程。[CLI 参考](../reference/cli.md)说明资源限制和退出状态。

## 安装与更新

使用 `wombat --version`、`wombat system doctor --project PATH --json` 和 `wombat system update --check` 检查安装。更新和恢复见[安装指南](installation.md)。

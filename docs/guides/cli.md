# Wombat 命令行

中文 | [English](cli.en.md)

## 检查和改进 Harness

运行 `wombat system api harness --output-schema --json` 查看请求与结果契约。向 `wombat system call --json` 的标准输入提交包含 `method: "harness"` 和 `params` 的 JSON 对象。

用 `check` 传入项目绝对路径和选定的 `configurationHosts`（`codex` 或 `claude-code`）。用 `recheck` 传入原 `checkId` 和可选的 `findingId` 复查。发现项提供修复时，用 `change_review` 查看 `changeId` 对应差异，经批准后用 `change_apply` 应用具体修订，或用 `change_undo` 和返回的 `receiptId` 撤销。

用 `trial_plan`、`trial_run` 和 `trial_status` 完成 Codex 受控对照。推荐的候选也通过同一入口审阅和应用。应用后可用 `trial_verify` 检查实际加载。

[插件指南](plugin.md)说明范围及审阅流程。[CLI 参考](../reference/cli.md)说明资源限制和退出状态。

## 安装与更新

使用 `wombat --version`、`wombat system doctor --project PATH --json` 和 `wombat system update --check` 检查安装。更新和恢复见[安装指南](installation.md)。

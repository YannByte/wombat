# CLI 入口

中文 | [English](README.md)

CLI 提供结构化 Harness 调用、契约发现与安装操作。见 [CLI 指南](../../docs/guides/cli.md)和[模块指令](AGENTS.md)。

用 `wombat check` 执行本机检查，可加 `--agent` 选择 Agent。加 `--json` 获取请求状态、摘要和 `data` 中的检查结果。Wombat 主 Skill 直接使用当前 Agent 对话。

唯一产品方法为 `harness`。`system api` 查看契约。`system call` 从标准输入接收一个 JSON 对象，上限为 1 MiB。读取期限为 10 秒，输出上限为 2 MiB。JSON 结果写入标准输出。

调用成功退出码为 0。输入无效或操作失败时退出码为 1。取消时退出码为 130。写入中断时，先核对改动的恢复状态再重试。

`system doctor` 检查本机运行时、插件发现和资源兼容性。`system update` 更新受管理的运行时。

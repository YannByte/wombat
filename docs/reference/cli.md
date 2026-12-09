# CLI 行为

中文 | [English](cli.en.md)

唯一产品方法为 `harness`。`system api` 查看契约，不启动试跑。`system call` 从标准输入接收一个 JSON 对象，上限为 1 MiB。读取期限为 10 秒，输出上限为 2 MiB。JSON 结果写入标准输出。

调用成功退出码为 0。试跑未完成时退出码为 2，并返回阶段和失败代码。输入无效或操作失败时退出码为 1。取消时退出码为 130。写入中断后，应先审阅写入提案的恢复状态后再重试。

`system doctor` 检查本机运行时、插件发现和资源兼容性。`system update` 更新受管理的运行时。调用方式见 [CLI 指南](../guides/cli.md)。

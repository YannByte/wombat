# 客户端行为

中文 | [English](client.en.md)

客户端导出生成的 Harness 请求、结果和校验契约。Node 入口通过有界的本机 Rust 子进程处理状态请求，在私有试跑目录中启动 Codex 会话。取消或超时时写入可能已经提交，重试前先读取试跑状态。

Node 入口也为安装检查提供插件发现和资源兼容性信息。模块职责见[架构](../development/architecture.md)。

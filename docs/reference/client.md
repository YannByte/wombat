# 客户端行为

中文 | [English](client.en.md)

客户端导出生成的 Harness 请求、结果和校验契约。Node 入口在私有工作区运行 Codex 会话，并在同一进程更新试跑状态。进程中断后，先查看状态再重试写入。

Node 入口也为安装检查提供插件发现和资源兼容性信息。模块职责见[架构](../development/architecture.md)。

# 客户端行为

中文 | [English](client.en.md)

客户端导出生成的 Harness 请求、结果和校验契约。Node 入口执行工作区检查，保存候选修订和回执，并协调应用与撤销。进程中断后，先审阅改动状态再重试写入。

Node 入口也为安装检查提供插件发现和资源兼容性信息。模块职责见[架构](../development/architecture.md)。

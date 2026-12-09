# Wombat 架构

中文 | [English](architecture.en.md)

Wombat 通过 CLI 和一个 Codex Skill 提供工作区 Harness 改进流程。

| 模块 | 职责 |
|---|---|
| `core/` | 版本绑定状态、对照建议、应用与撤销、公开 DTO |
| `client/` | 生成契约与校验、有界内核子进程、隔离的 Codex 宿主 |
| `cli/` | 帮助、输入限制、JSON、退出状态和安装操作 |
| `plugin/` | 选择任务材料、引导审阅试跑、发起获准操作 |

试跑固定选定输入和检查条件。宿主运行隔离会话并收集证据。Rust 验证结果并维护状态。经过审阅的改动可按版本应用或撤销。加载与任务行为分别取证。

工程检查见[交付流程](workflow.md)，未完成的验收见[提案](../decisions/proposed/product/2026-11-20-harness-improvement.md)。

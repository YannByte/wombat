# Wombat 架构

中文 | [English](architecture.en.md)

Wombat 通过 CLI 和一个 Codex Skill 提供工作区 Harness 改进流程。

| 模块 | 职责 |
|---|---|
| `client/` | 规则判定、候选修订、应用与撤销、公开契约和宿主发现 |
| `cli/` | 帮助、输入限制、JSON、退出状态和安装操作 |
| `plugin/` | 引导检查与候选审阅、发起获准操作 |

TypeScript 状态模块保存检查证据、候选修订及应用回执。审阅后的改动按活跃修订和文件前提应用，撤销按应用回执核对写入内容。

工程检查见[交付流程](workflow.md)，未完成的验收见[提案](../decisions/proposed/product/2026-11-20-harness-improvement.md)。

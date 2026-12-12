# Wombat 架构

中文 | [English](architecture.en.md)

Wombat 通过一个 CLI 和一个 Codex Skill 改进当前工作区的 Harness。项目采用 TypeScript 模块化单体。

| 模块 | 职责 |
|---|---|
| `protocol/` | 维护公开请求与结果契约、生成类型、Schema 和校验器、错误码及共用展示文案。运行时代码无第三方包或 Node 依赖。 |
| `engine/` | 编排检查、候选修订、工作区写入和 Skill 验证。宿主和基础设施提供原生观察、本地存储、工作区锁和子进程管理。 |
| `cli/` | 负责帮助、输入限制、JSON、退出状态和安装命令，使用引擎和协议的公开入口。 |
| `plugin/` | 交付一个主 Skill，引导检查、验证与审阅，并发起已授权操作。 |

应用层通过公开命令与稳定引用协调检查、改动和验证域。应用层向检查域提供创建候选的入口，向改动域提供查询检查证据的入口，向验证域提供确切候选修订及宿主能力。各领域通过宿主端口和共用基础设施工作。Codex 原生观察以及 Codex、Claude Code 和 DSH 的静态布局由宿主适配层维护。

检查证据、候选修订、验证报告和回执保存在本机 Wombat 数据目录。应用时校验活跃修订和文件前提，撤销时校验回执对应的写入内容。源码和交付检查见[交付流程](workflow.md)，待实现的验证与经验流程见 [RSI 框架设计](../decisions/proposed/architecture/2026-12-11-harness-rsi-framework-design.md)。

# Workspace 工作区

[English](README.md) | 中文

Workspace 负责资产、候选修订、写入和回执。静态检查使用工作区提供的只读事实。Evaluation 保管试跑证据，Improvement 保管提案和选择。进程中断后，先审阅改动状态再重试写入。

同一工作区的写入串行执行。应用或撤销前核对修订与文件指纹，先保存写入意图。中断后按实际内容恢复或报告冲突。[本机数据目录](../../docs/reference/privacy.md)中，每个工作区的 `workspace.db` 保存检查证据、改动回执、评测、探索和经验确认记录。完整修订和试跑证据分别保存在 `artifacts/revisions/` 和 `artifacts/trials/`。用例和回归集定义使用 YAML，经验使用 Markdown。冻结的输入和定义保存在 `artifacts/snapshots/`。

经验按工作区保存，提议与确认分别记录。Workspace 按行定位组件。只有单行新增或替换且效果可单独核实时才允许复用。验证前重新读取原修订，核对依赖与产物指纹。撤销、停用或证据失效会阻止后续复用。

Agent 适配器提供静态事实和原生观察。Agent 支持范围见 [CLI 指南](../../docs/guides/cli.md)，公开字段见[协议](../../protocol/README.zh-CN.md)，开发约束见[模块指令](../AGENTS.md)。

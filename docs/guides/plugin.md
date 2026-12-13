# 改进工作区指令

中文 | [English](plugin.en.md)

## 检查工作区

调用 `$wombat:wombat`，请它检查当前工作区的 Codex、Claude Code 或 DeepSeek Harness 配置。基础检查读取选定范围的指令、Skill、Hook 和工作流引用，返回位置与证据。能确定修复时，先审阅差异，再授权应用并复查。仅有静态声明时，实际加载和权限仍需 Agent 证据。

## 审阅和应用修订

让主 Skill 展示候选的确切差异。确认后应用并记录回执。遇到冲突时重新读取当前文件并审阅。用回执撤销已应用的改动。相关请求见[命令行指南](cli.md)。

## 验证 Skill 发现与触发

对已审阅的单文件 Skill 候选，可请主 Skill 验证静态与原生发现，并按需纳入相关指令、其他可见 Skills 与依赖文件。要在 Codex 隔离会话中测试触发，先商定自然正例、反例、可选显式调用用例与固定模型；调优触发描述时启用 `descriptionOnly` 并区分开发与留出用例。Claude Code 与 DeepSeek Harness 当前提供静态发现，任务产物仍需独立验收，详见[命令行指南](cli.md)和[隐私说明](../reference/privacy.md)。

## 排查插件问题

安装或发现异常时运行 `wombat system doctor --json`。恢复方式见[安装指南](installation.md)，本机数据见[隐私说明](../reference/privacy.md)。

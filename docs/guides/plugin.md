# 改进工作区指令

中文 | [English](plugin.en.md)

## 检查工作区

调用 `$wombat:wombat`，请它检查当前工作区的 Codex 或 Claude Code 配置。基础检查读取选定范围的指令、Skill、Hook 和工作流引用，返回位置与证据。能确定修复时，先审阅差异，再授权应用并复查。仅有静态声明时，实际加载和权限仍需宿主证据。

## 审阅和应用修订

让主 Skill 展示候选的确切差异。确认后应用并记录回执。遇到冲突时重新读取当前文件并审阅。用回执撤销已应用的改动。相关请求见[命令行指南](cli.md)。

## 排查插件问题

安装或发现异常时运行 `wombat system doctor --json`。恢复方式见[安装指南](installation.md)，本机数据见[隐私说明](../reference/privacy.md)。

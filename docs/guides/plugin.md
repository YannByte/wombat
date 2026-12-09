# 改进工作区指令

中文 | [English](plugin.en.md)

## 检查工作区

调用 `$wombat:wombat`，请它检查当前工作区的 Codex 或 Claude Code 配置。基础检查读取选定范围的指令、Skill、Hook 和工作流引用，返回位置与证据。能确定修复时，先审阅差异，再授权应用并复查。仅有静态声明时，实际加载和权限仍需宿主证据。

<a id="harness-trial"></a>

<a id="harness-workflow"></a>

## 运行试跑

先[安装插件](installation.md)。在 macOS arm64 上，用新 Codex 对话打开包含根目录 `AGENTS.md` 的工作区。调用 `$wombat:wombat`，说明任务、要改进及保留的行为、选定的文本文件。可直接提供新任务，也可提供过去任务的相关片段。

审阅范围、检查条件与会话次数。试跑在相同条件下执行原版、工作方法候选、领域候选和组合版。另有两个会话负责提出和组合改动。命令检查观察指定命令的成功执行事件，文件检查核对实际产物。

审阅差异和检查结果后，再授权应用。写入后用新会话验证加载。撤销时使用该次应用的回执。如果项目文件发生变化，先审阅冲突再继续。

## 排查插件问题

安装或发现异常时运行 `wombat system doctor --json`。恢复方式见[安装指南](installation.md)，试跑数据见[隐私说明](../reference/privacy.md)。

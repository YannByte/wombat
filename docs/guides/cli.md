# Wombat 命令行

中文 | [English](cli.en.md)

## 检查和改进 Harness

运行 `wombat system api harness --output-schema --json` 查看请求与结果契约。向 `wombat system call --json` 的标准输入提交包含 `method: "harness"` 和 `params` 的 JSON 对象。

用 `check` 传入项目绝对路径和选定的 `configurationHosts`（`codex` 或 `claude-code`）。用 `recheck` 传入原 `checkId` 和可选的 `findingId` 复查。发现项提供修复时，用 `change_review` 查看 `changeId` 对应差异，经批准后用 `change_apply` 应用具体修订，或用 `change_undo` 和返回的 `receiptId` 撤销。

Check 返回一份有字节预算的 JSON 摘要。`summary.totals` 统计完整检查的结果。`summary.matched` 和 `summary.returned` 分别表示本次响应选中的总数和实际返回的数量。`truncated` 表示扫描遇到了限制，`summary.coverage` 统计完整覆盖记录。`summary.reportPath` 指向本地报告，包含完整发现项、已读文件和实际检查的文档。

用 `check_findings` 传入 `checkId`，并按项目相对路径 `path`、规则 `rule` 或状态 `status` 查询已保存的结果。查询默认返回已确认问题和未确认项。传入 `findingId` 可取单条证据。整次 `recheck` 的 `changes` 汇总新增、已解决、已移除、仍存在及无法匹配的发现项。

如果 Skill 源码在宿主约定目录之外，用 `sourceSkillRoots` 指定相对于项目根目录的路径，例如 `["skills", "plugin/skills"]`。每个根目录下支持一层命名目录，每个 Skill 由其中的 `SKILL.md` 描述。在 `coverage` 查看检查根、部分排除项和扫描限制。源码检查提供静态证据，安装和加载需要宿主观察。

Markdown 本地引用以包含它的文件为基准，检查会继续追踪工作流明确使用的材料。Make 检查在选定工作目录内查找单个字面目标。动态目标或工作目录不明确时，可能返回 `unconfirmed`。检查只读文件，不执行工作流命令。

用 `trial_plan`、`trial_run` 和 `trial_status` 完成 Codex 受控对照。推荐的候选也通过同一入口审阅和应用。应用后可用 `trial_verify` 检查实际加载。

[插件指南](plugin.md)说明范围及审阅流程。[CLI 参考](../reference/cli.md)说明资源限制和退出状态。

## 安装与更新

使用 `wombat --version`、`wombat system doctor --project PATH --json` 和 `wombat system update --check` 检查安装。更新和恢复见[安装指南](installation.md)。

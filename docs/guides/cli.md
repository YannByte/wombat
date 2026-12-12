# Wombat 命令行

中文 | [English](cli.en.md)

## 检查和改进 Harness

运行 `wombat system api harness --output-schema --json` 查看请求与结果契约。向 `wombat system call --json` 的标准输入提交包含 `method: "harness"` 和 `params` 的 JSON 对象。

用 `check` 传入项目绝对路径。项目有 `.dsh` 目录或在 `package.json` 里声明 DSH 时，Check 自动选用 DSH 检查规则。其余项目默认使用 Codex。也可以用 `configurationHosts` 选择 `codex`、`claude-code` 或 `dsh`。用 `recheck` 传入原 `checkId` 和可选的 `findingId` 复查。发现项提供修复时，使用所返回的 `changeId` 进入候选审阅。

Check 返回一份有字节预算的 JSON 摘要。`summary.totals` 统计完整检查的结果。`summary.matched` 和 `summary.returned` 分别表示本次响应选中的总数和实际返回的数量。`truncated` 表示扫描遇到了限制，`summary.coverage` 统计完整覆盖记录。`summary.reportPath` 指向本地报告，包含完整发现项、已读文件和实际检查的文档。

用 `check_findings` 传入 `checkId`，并按项目相对路径 `path`、规则 `rule` 或状态 `status` 查询已保存的结果。查询默认返回已确认问题和未确认项。传入 `findingId` 可取单条证据。整次 `recheck` 的 `changes` 汇总新增、已解决、已移除、仍存在及无法匹配的发现项。

Check 自动将项目根目录的 `skills/` 作为源码目录，也可用 `sourceSkillRoots` 补充 `plugin/skills` 等项目相对路径。源码目录支持一层命名目录，每个 Skill 由其中的 `SKILL.md` 描述。DSH 还会检查项目里的 `.dsh/skills/` 和 `.agents/skills/`，包括平铺的 Markdown Skill。同名时，DSH 专用目录优先于共享目录。在 `coverage` 查看发现根和排除项。

Check 沿 `package.json` 的 `dsh.bundle.patch` 检查各个 patch 的路径和 YAML 列表结构，嵌入表达式按数据读取。报告也检查包声明的 `scripts.check` 入口，以及包声明了 `prompts/` 时其中的 Markdown 文件。DSH Profile 实际合并出的配置和加载情况需要运行时证据。

Markdown 本地引用以包含它的文件为基准，检查会继续追踪工作流明确使用的材料。Make 检查在选定工作目录内查找单个字面目标。动态目标或工作目录不明确时，可能返回 `unconfirmed`。检查只读文件，不执行工作流命令。

[插件指南](plugin.md)说明范围及审阅流程。[CLI 参考](../reference/cli.md)说明资源限制和退出状态。

## 审阅和应用候选

用 `change_review` 传入 `changeId` 查看活跃修订，也可同时传入 `revision` 查看历史差异。经用户确认，向 `change_apply` 传入审阅返回的 `changeId`、`revision` 和 `activationVersion`。撤销用 `change_undo` 和应用返回的 `receiptId`。写入前核对目标和依赖，撤销前核对本次写入的内容，以保留用户后续编辑。

用 `propose` 提交单个工作区 `SKILL.md`。传入项目绝对路径 `project`、相对路径 `path`、原文件 SHA-256 `expectedSha256`、完整的 `content` 和 `goal`。新建时传入 `expectedSha256: null`。要修改现有候选，用 `propose` 传入 `changeId`、当前 `activationVersion` 和新 `content`。保存候选后审阅差异。实际发现、加载与任务结果分别使用相应的证据。

经用户确认，可以用 `change_reselect` 回选同一改动内有 Check 证据的旧修订。提交 `changeId`、目标 `revision`、当前 `activationVersion`、`reason` 和 `requestId`。回选后重新确认写入，提交新活跃版本。重复发送相同回选请求会返回对应的切换结果。

## 验证 Skill 候选的发现与触发

用 `skill_evaluate` 传入候选的 `changeId`、`revision` 和目标 `host`。候选路径使用宿主原生布局，例如 Codex 的 `.agents/skills/<name>/SKILL.md`。如需复现选定任务的上下文，用 `files` 提供工作区内的相对路径，纳入有关指令、其他可见 Skills 和依赖资源。基线和候选使用同一份已选快照。新建基线缺少目标 Skill，更新基线使用原内容。

省略 `cases` 时只验证发现。对 Codex 补充固定的 `model` 和任务用例，即可运行隔离会话。用 `positive` 测应命中的请求，用 `negative` 测相似但不适用的请求，用 `explicit` 单独检查显式指定。只比较描述时设 `descriptionOnly` 为 `true`，用 `split` 区分开发样例 `development` 和留出样例 `holdout`。调优期间保留独立请求，选定修订后再运行留出样例。

结果分别记录静态发现、宿主发现与每条请求的触发判定。Claude Code 和 DSH 当前提供静态发现。Codex 的运行时探测依赖可用的模型和原生事件，证据不足的用例返回 `unconfirmed`。本地报告按候选修订保存，见 `reportPath`。提交新修订后可用同一批开发样例比较；任务产物仍需独立验收。模型会话的数据范围见[隐私说明](../reference/privacy.md)。

## 安装与更新

使用 `wombat --version`、`wombat system doctor --project PATH --json` 和 `wombat system update --check` 检查安装。更新和恢复见[安装指南](installation.md)。

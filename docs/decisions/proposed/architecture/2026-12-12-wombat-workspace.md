# 决策记录：项目专属 Wombat 工作区

中文 | [English](2026-12-12-wombat-workspace.en.md)

Status: proposed

## 问题

当前 Wombat 将本地数据按数据类型平铺在 `$WOMBAT_DATA_HOME` 下的哈希命名目录中（如 `changes-v2/<uuid>.json`、`evaluations-v1/<uuid>.json`、`lessons-v1/<sha256>.json`）。这种布局便于程序定位，却存在四个明显痛点：人类难以直接查看、手工微调或按项目备份评测 Case、夹具与经验；新增的回归集（`suites`）与本地审阅页 HTML（`reports`）缺少围绕单个被优化项目的统一归属；清理或迁出单个项目的 Wombat 数据成本高；随着 Wombat 演进为面向工作区的独立改进代理与本地工作台，需要一个可读、隔离且不污染业务仓库 Git 的专属工作区。本子决策承接 [Harness RSI 应用架构](2026-12-09-harness-rsi-application-architecture.md)，并为[轻量评测 Case 与回归集技术方案](2026-12-12-evaluation-cases-design.md)提供统一存储边界。

## 方案

为每个被优化的目标项目在项目外建立一对一的 **Wombat 专属工作区**，集中承载面向人类审阅与复用的项目级 Wombat 资产，同时对既有本地运行态目录保持向后兼容并支持渐进迁入。

### 路径映射与目录结构

在 `engine/src/infra/workspace-files.ts` 中新增 `wombatWorkspace(project)` 解析器：先通过 `realpathSync(project)` 归一化目标项目根目录，再映射到 `$WOMBAT_DATA_HOME/workspaces/<project-slug>-<sha256(project).slice(0,12)>/`。其中 `<project-slug>` 为项目目录基名清洗后的安全 ASCII 前缀（兜底为 `workspace`），12 位十六进制摘要防止同名项目冲突。创建工作区目录时使用 `0o700` 权限，所有文件写入遵循 `atomicWrite(..., 0o600)` 与 `withWorkspaceLock`；`outsideProject()` 强制校验整个 `workspaces` 根路径位于目标项目之外，守住[隐私规则](../../../reference/privacy.md)且绝不污染业务仓库 Git。

```text
$WOMBAT_DATA_HOME/workspaces/<project-slug>-<shortHash>/
├── workspace.json
├── cases/
│   ├── index.json
│   └── <case-slug>-<id8>.json
├── fixtures/
│   └── <caseId>/
├── suites/
│   └── <suiteRunId>.json
├── sessions/
│   └── <sessionId>.jsonl
└── reports/
    └── <reportId>.html
```

各路径职责如下：

- `workspace.json`：版本化元数据（`version: 1`、目标项目绝对路径 `project`、创建时间 `createdAt`、工作区标识符），支持后续扩展宿主偏好与旧数据迁移指针；读取时校验 `project` 一致性，损坏或不支持的版本拒绝覆写且不删除用户文件。
- `cases/`：存放带 `sha256` 完整性校验的 `index.json` 与格式化、人眼可读的单 Case 定义文件，便于用户查看、手工微调或单独建私有仓库备份。
- `fixtures/`：存放显式选择冻结的微缩测试夹具，使跨模型对比在业务仓库重构后仍可稳定复跑。
- `suites/`：存放回归集计划、进程租约、逐 Case checkpoint 与对比结果矩阵。
- `sessions/`：存放 [Wombat 领域 Agent 运行时](2026-12-12-wombat-agent-runtime.md)的树状 JSONL 会话日志与待确认门禁状态，支持跨进程与宿主对话压缩后无缝恢复。
- `reports/`：存放由[本地静态审阅页生成与数据契约](2026-12-12-local-review-report.md)产出的离线单文件审阅页 HTML，直接消费同工作区数据。

### 与既有本地目录的渐进兼容

采用“新增资产先落地、旧目录保持兼容、后续渐进迁入”的策略：

1. 新引入的 Case 资产（`cases/`）、冻结夹具（`fixtures/`）、回归集（`suites/`）、Agent 会话日志（`sessions/`）与本地审阅页（`reports/`）直接写入对应的 Wombat 专属工作区。
2. 既有的平铺目录（`changes-v2/`、`evaluations-v1/`、`skill-evaluations-v1/`、`lessons-v1/`、`explorations-v1/`、`reflections-v1/`、`blind-reviews-v1/`）保持原路径与读取契约不变，不破坏任何既有回执、归档修订或恢复流程。
3. 后续需要统一整理或导出项目档案时，可在同一工作区下预留 `lessons/` 与 `runs/` 子目录并按需提供显式迁移工具，迁移过程保持幂等且不删除原始记录直至校验通过。

### 隐私边界与显式分享

Wombat 专属工作区默认属于本地私有存储，严禁自动向目标业务仓库写入未脱敏内容。当团队需要共享脱敏后的评测 Case 或经验时，通过显式脱敏导出命令输出到用户指定路径（如业务仓或独立私有仓库），导出前执行路径与凭据检查门禁。

## 考虑过的方案

- **将工作区直接建在业务仓库内的 `.wombat/` 目录**：容易把包含私有对话、真实任务 prompt、纠偏摘录或沙箱产物的运行态误提交进业务 Git，直接违背[隐私规则](../../../reference/privacy.md)。
- **集中式单目录 Vault（把多个项目的 Case 与实验混放于一个用户目录）**：缺少与目标项目绝对路径的一对一强绑定，容易引发跨项目路径混淆、锁粒度放大及权限边界模糊；一对一映射同时支持在 `$WOMBAT_DATA_HOME/workspaces/` 下集中浏览所有项目工作区。
- **一次性把所有既有运行态目录强制迁移进新工作区**：改动面过大，可能影响既有变更回执、撤销与中断恢复路径；渐进兼容策略风险更低且可立即服务新功能。

## 验收条件

1. `wombatWorkspace(project)` 能基于真实项目路径确定性地解析并初始化 `$WOMBAT_DATA_HOME/workspaces/<project-slug>-<shortHash>/` 与 `workspace.json`，同名但不同路径的两个项目映射到互不冲突的目录。
2. 符号链接或自定义 `WOMBAT_DATA_HOME` 指向目标项目内部时被 `outsideProject()` 拒绝；工作区目录与文件保持 `0o700` / `0o600` 权限，绝不向目标业务仓库写入任何文件。
3. 损坏或更高版本号的 `workspace.json` 会返回 `INVALID_RECORD` 并保持原文件不被覆盖或删除。
4. 新增的 `cases/`、`fixtures/`、`suites/`、`sessions/`、`reports/` 正常落入专属工作区，同时既有 `changes-v2`、`evaluations-v1`、`skill-evaluations-v1`、`lessons-v1`、`explorations-v1`、`reflections-v1` 的读写与恢复回归测试全部保持通过。

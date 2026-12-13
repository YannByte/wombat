# 开发与交付约定

中文 | [English](workflow.en.md)

职责见[架构](architecture.md)，字段见[契约](../../protocol/README.zh-CN.md)，规则见 [AGENTS.md](../../AGENTS.md)。

## 代码规范

- 新能力提供 CLI 与无 TTY 接口。改 DTO 时验证所有调用方的取消、错误和状态。
- 在配置、文件、进程和网络边界校验输入，内部类型化值免重复校验。启用 strict。新增 any 或断言须说明原因，禁用双重断言。
- 封闭联合按判别字段穷尽处理；开放来源值有未知分支。所属入口一次解析默认值，尽早报告可确认的配置错误。
- 操作本身执行授权及版本检查，不只靠页面禁用或包装过滤；验证直接及其他入口不能绕过。
- 异步操作用单个控制器或事务，额外状态须有独立职责。完成、失败、取消均结算。限时等待子任务，丢弃迟到的视图更新。
- 持久提交成功才发布状态或通知；失败保留已提交事实。缓存与展示派生自同一权威结果。
- 完整输出或保留值可知时限制资源，包含信封、元数据及多字节编码；覆盖最小值、精确边界和单块超限。
- catch 只包围预期失败操作；说明忽略错误的原因，保留可观察失败。回调异常不能破坏无关请求或清理。
- 注释写调用者所需的行为、失败、时机及所有权；理由链接决策，不复述代码或审阅。更新所属说明，局部改动不建决策。


## 验证

用 [WorkBuddy-Bench](workbuddy.md) 对比 Office 任务的基线与单轮 RSI。该实验独立于常规仓库检查。

`corepack pnpm repo:check` 独立于平台构建和 dist。脚本见 [scripts/AGENTS.md](../../scripts/AGENTS.md)，范围见 [wombat-verify](../../.agents/skills/wombat-verify/SKILL.md)。审阅及行为测试验证语义，静态检查不能全覆盖。

```sh
corepack pnpm build
corepack pnpm typecheck
corepack pnpm contracts:check
corepack pnpm test
```

按改动选命令，完整链路全部执行。集成测试和端到端测试先构建 dist；复用有效检查。用真实装配入口验证产品行为，手工 mock 不能证明交付；可替换外部服务及非确定输入。独立核实结果。

分别验证安装资产和组装 CLI，覆盖取消、失败和恢复。性能评估固定语料与发行构建，分别记录缓存、启动、耗时、峰值内存及结果一致性。

依赖变化运行 `corepack pnpm licenses:generate` 和 `corepack pnpm licenses:check`。按[发行 Skill](../../.agents/skills/wombat-release/SKILL.md)验证目标平台及干净安装。只报告实际验证，构建不替代产品或平台验收。

### CI

main 推送与完整调度全量验证。main 运行互不取消，同一 PR 只保留最新运行。仅纯文档 PR 可跳过平台矩阵，产品指令、Skill、生成契约和许可清单仍须验证。分支保护使用最终检查 `CI`，必要阶段失败、取消或意外跳过都算失败。

Ubuntu 检查仓库规则。五个目标验证 CLI 和安装。打包复用已核验的 Linux CLI、各目标运行时及许可。缓存 pnpm 存储，复用前核对来源、提交、平台与哈希。用 `corepack pnpm ci:timings -- --output-dir /tmp/wombat-ci --label before --logs` 分析排队、准备与验证耗时。

### 失败排查

- `test:repo` 无需构建。CI 在 Linux、macOS 和 Windows 上运行源码工具检查。本地发行在构建前检查源码，另行验证产品与安装。
- 保留时间精度。按实例认定进程归属，PID 和端口可能复用。超时竞速用稳定错误码，清理须确认。
- 区分启动、就绪与验收。用同版本的完成结果验证，不能靠等待推断。
- 停止重试，保留阶段、日志、源码版本及环境。先查根因与上游文档，再重跑、调参或延长超时。
- 检查共享假设的调用方、平台、构建前置及 CI/发行流程，批量修复并补回归后验证。
- 先复现整类问题，再统一检查改动，之后才运行昂贵的平台或发行任务；只复用仍有效的通过证据。

# CI 执行与构建复用

中文 | [English](ci.en.md)

main 的 push 运行互不取消；同一 PR 的连续运行取消旧任务。只有确认仅修改说明文档的 PR 才跳过重型矩阵；产品指令、Skill 资源、生成协议和许可证清单仍须验证。名为 `CI` 的轻量最终检查始终给出结果；必要阶段失败、取消或意外跳过时，该检查失败。分支保护应使用这个稳定检查。main 和显式完整调度始终运行全部检查，包括 main 上的纯文档提交，保持发版来源校验不变。

Ubuntu 运行仓库规则，macOS 和 Windows 也运行源码工具测试。五个目标平台分别运行组装后的 CLI 测试和安装验收。发行组装复用通过验证的 Linux CLI 和各目标的 Node.js 运行时及许可声明。

Node 配置步骤缓存 pnpm 存储。构建复用前核对来源、提交、运行时平台及产物哈希。契约检查直接从 TypeScript 定义验证生成物。使用 `corepack pnpm ci:timings -- --output-dir /tmp/wombat-ci --label before --logs` 区分排队、准备和验证耗时。

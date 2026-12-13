# Wombat 协议

[English](README.md) | 中文

维护公开请求、结果和错误契约，导出生成的 Schema、校验器和可移植的多语言入口。见[模块指令](AGENTS.md)。

`protocol/contracts/schemas.ts` 定义请求和响应结构。修改定义后运行 `corepack pnpm contracts:generate`。运行 `corepack pnpm contracts:check` 检查 Schema、类型和校验器是否一致。

Agent 请求协议为第 5 版，接收 Harness 方法。Harness 结果契约为第 3 版，改动结果携带活跃修订及活跃版本。检查结果有独立的记录版本。安装检查有自己的输出 Schema。通过 [CLI 发现入口](../docs/guides/cli.md)选择相应契约。

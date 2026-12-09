# 生成契约

中文 | [English](contracts.en.md)

`client/contracts/schemas.ts` 定义请求和响应结构。修改定义后运行 `corepack pnpm contracts:generate`。运行 `corepack pnpm contracts:check` 检查 Schema、类型和校验器是否一致。

Agent 请求协议为第 4 版，接收 Harness 方法。试跑存储版本和结果版本独立。安装检查有自己的输出 Schema。通过 [CLI 发现入口](../guides/cli.md)选择相应契约。

# Wombat 协议

[English](README.md) | 中文

内部 TypeScript 契约定义操作输入、结果与存储记录。CLI 在进程内完成校验，对外提供[具名命令](../docs/guides/cli.md)。见[模块指令](AGENTS.md)。

修改 `protocol/contracts/schemas.ts` 或其引用的定义后，执行 `corepack pnpm contracts:generate` 和 `corepack pnpm contracts:check`。仅帮助和安装诊断发布输出 Schema。

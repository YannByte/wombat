# Wombat protocol

English | [中文](README.zh-CN.md)

Internal TypeScript contracts describe operation inputs, results and stored records. The CLI validates these inside the process. The public interface consists of [named commands](../docs/guides/cli.en.md). See the [module instructions](AGENTS.md).

Edit `protocol/contracts/schemas.ts` or the definitions it imports. Run `corepack pnpm contracts:generate` and `corepack pnpm contracts:check`. Only help and installation diagnostics publish output schemas.

# Wombat protocol

English | [中文](README.zh-CN.md)

Public request, result, and error contracts include generated schemas, validators, and a portable locale entry. See [module instructions](AGENTS.md).

`protocol/contracts/schemas.ts` defines request and response shapes. Run `corepack pnpm contracts:generate` after changing a definition. Run `corepack pnpm contracts:check` to detect drift in schemas, types and validators.

Agent request protocol 5 accepts the Harness method. Harness result contract 3 includes the active revision and activation version in change results. Check results keep their own output version. Installation checks have their own output schema. Use [CLI discovery](../docs/guides/cli.en.md) to select the applicable schemas.

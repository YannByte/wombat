# Generated contracts

[中文](contracts.md) | English

`client/contracts/schemas.ts` defines request and response shapes. Run `corepack pnpm contracts:generate` after changing a definition. Run `corepack pnpm contracts:check` to detect drift in schemas, types and validators.

The Agent request protocol is version 4 and accepts the Harness method. Trial storage and result versions remain independent. Installation checks have their own output schema. Use [CLI discovery](../guides/cli.en.md) to select the applicable schemas.

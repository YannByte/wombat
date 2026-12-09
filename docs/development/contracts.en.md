# Generated contracts

[中文](contracts.md) | English

Rust DTOs define request and response shapes. Run `corepack pnpm contracts:generate` after changing a DTO. Run `corepack pnpm contracts:check` to detect drift in schemas, types and validators.

The Agent request protocol is version 3 and accepts the Harness method. Trial storage and result versions remain independent. Installation checks have their own output schema. Use [CLI discovery](../guides/cli.en.md) to select the applicable schemas.

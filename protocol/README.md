# Wombat protocol

English | [中文](README.zh-CN.md)

Public request, result, and error contracts include generated schemas, validators, and a portable locale entry. See [module instructions](AGENTS.md).

`protocol/contracts/schemas.ts` defines request and response shapes. Run `corepack pnpm contracts:generate` after changing a definition. Run `corepack pnpm contracts:check` to detect drift in schemas, types and validators.

Agent request protocol 7 exposes `agent_list` and `model_list` through the `harness` method. Select the executor with `agent`, the improver with `improverAgent` and the reviewer with `reviewerAgent`. Each role can use its own model. Both methods use `improvement_start`. Send `project` and `explorationId` to `improvement_status` and include `segmentId` for `improvement_resume` or `improvement_stop`. Harness result contract 5 exposes references to the selected trial’s files in `selection.artifacts`. It records the role selections and includes the active revision and activation version in change results. Check results keep their own output version. Installation checks have their own output schema. Use [CLI discovery](../docs/guides/cli.en.md) to select the applicable schemas.

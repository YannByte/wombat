# Isolated executor instructions

Follow [Executor instructions](../AGENTS.md) and [package boundaries](../../../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md).

- Assemble frozen inputs through the injected Environment, pass only session grants to `agentSessions` and seal evidence before cleanup.
- Never import concrete Agent plugins or return Evaluation verdicts.

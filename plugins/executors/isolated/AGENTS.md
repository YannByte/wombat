# Isolated executor instructions

Follow [Executor instructions](../AGENTS.md) and [package boundaries](../../../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md).

- Prepare clean trial copies, invoke injected `agentSessions` and seal evidence before cleanup.
- Never import concrete Agent plugins or return Evaluation verdicts.

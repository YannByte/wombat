# Deterministic evaluator instructions

Follow [Evaluator instructions](../AGENTS.md) and [package boundaries](../../../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md).

- Evaluate artifact and command criteria without model calls or storage access.
- Never import sibling evaluator packages or edit Trials directly.

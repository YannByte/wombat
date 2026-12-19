# Content evaluator instructions

Follow [Evaluator instructions](../AGENTS.md) and [package boundaries](../../../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md).

- Grade content criteria through the injected `structuredCall` service and authorized evidence only.
- Never import sibling evaluator packages or edit Trials directly.

# Blind evaluator instructions

Follow [Evaluator instructions](../AGENTS.md) and [package boundaries](../../../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md).

- Compare anonymous deliveries through the injected `structuredCall` service without authorship leaks.
- Never import sibling evaluator packages or edit Trials directly.

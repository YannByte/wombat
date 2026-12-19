# HTML renderer instructions

Follow [Renderer instructions](../AGENTS.md) and [package boundaries](../../../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md).

- Render only the supplied read-only report model as escaped offline HTML without storage or Agent calls.
- Never import sibling renderer packages or modify workspace state.

# Renderer instructions

Follow [plugin instructions](../AGENTS.md) and [offline reports](../../docs/decisions/proposed/architecture/2026-12-12-local-review-report.en.md).

- Render the supplied read-only report model. Keep storage, Agent calls and change operations out of this plugin.
- Escape untrusted content and preserve redaction, evidence gaps and size bounds. Check offline operation, malicious text and inaccessible artifacts.
- Register by output format. Rendering a saved result must work without execution and model plugins.

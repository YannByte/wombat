# Renderer instructions

Follow the [offline report decision](../../docs/decisions/proposed/architecture/2026-12-12-local-review-report.en.md).

- Register by output format. Render only the supplied read-only model. Exclude storage access, Agent calls and change operations.
- Escape untrusted content. Preserve redaction, evidence gaps and size limits.
- Test saved reports offline without model or execution plugins. Include malicious text and inaccessible artifacts.

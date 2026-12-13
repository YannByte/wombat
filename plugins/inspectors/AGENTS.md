# Inspector instructions

Follow [plugin instructions](../AGENTS.md) and [Inspection rules](../../docs/decisions/proposed/architecture/2026-12-09-harness-rule-catalog.en.md).

- Provide versioned rules over read-only facts. Workspace supplies versioned facts. Inspection owns scope, coverage, findings, suggestions and rechecks. Workspace owns revisions. Never invoke a model or write the target.
- Preserve the difference between missing, unconfirmed and inapplicable evidence. Check duplicate IDs and scope-specific findings.
- Register rule groups separately. Get native path and Hook semantics from Agent facts. Keep individual rules in their group.

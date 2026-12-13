# Agent instructions

Follow [plugin instructions](../AGENTS.md) and [Agent capability rules](../../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md).

- Use Runtime session interfaces. Never import Evaluation. Check requested permissions before opening a session.
- Declare version, models, Harness, TaskSource and session access separately. Only Codex opens isolated sessions. Reject missing capabilities before invocation.
- Register one Agent plugin per product. Report native facts, precedence, sources and limits. Leave rules to Inspectors and roles to callers.
- Distinguish configuration, loading and execution. Bound processes, isolate sessions and clean up on cancellation. Test capability gaps, version drift and malformed events with synthetic fixtures.

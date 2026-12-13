# Host instructions

Follow [plugin instructions](../AGENTS.md) and [host capability rules](../../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md).

- Implement Runtime's SessionProvider. Never import Evaluation. Check requested permissions before opening a session.
- Offer Discovery, TaskSource and Session independently. Only Codex opens isolated sessions. Reject missing capabilities before invocation.
- Register one Host per product. Report native facts, precedence, sources and limits. Leave rules to Inspectors and roles to callers.
- Distinguish configuration, loading and execution. Bound processes, isolate sessions and clean up on cancellation. Test capability gaps, version drift and malformed events with synthetic fixtures.

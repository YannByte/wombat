# Agent instructions

Follow the [Agent capability rules](../../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md).

- Register one plugin per product. Declare version, models, Harness, TaskSource and session access separately. Report native facts, precedence, sources and limits. Rules evaluates these facts. Callers assign roles.
- Use Runtime session interfaces. Never import Evaluation. Reject missing capabilities or permissions before invocation. Only Codex currently opens isolated sessions.
- Isolate sessions and clean up on cancellation. Distinguish configuration, loading and execution. Test missing capabilities, version drift and malformed events with synthetic fixtures.

# Agent instructions

See [capabilities](../../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) and [static checks](../../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md).

- One plugin per product. Declare version, models, Harness, TaskSource and sessions separately. Callers assign roles.
- Keep native parsing, discovery, precedence and limits in each Agent plugin. No product switches in shared code. Send facts and sources to Workspace for Rules.
- Use Runtime sessions. Never import Evaluation. Check capabilities and permissions. Isolate sessions; clean up on cancel. Codex and DSH run tasks; Codex also reads/probes.
- Distinguish setup, loads and outcomes. Test capability gaps, version drift and malformed events with fixtures.

# Agent instructions

See [capabilities](../../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md) and [static checks](../../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md).

- One plugin per product. Declare version, models, Harness, TaskSource and sessions. Callers assign roles.
- Own native formats, discovery, precedence and limits. Send facts to Workspace for Rules. Keep product switches out of shared code.
- Use Runtime sessions. Never import Evaluation. Check native permissions and runner policy. Use SessionEnvironment for tools and delegated commands. Clean up on cancel.
- Separate setup, loads and outcomes. Test gaps, drift and malformed events.

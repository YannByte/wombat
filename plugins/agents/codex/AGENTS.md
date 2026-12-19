# Codex agent instructions

Follow [Agent instructions](../AGENTS.md) and [native static checks](../../../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md).

- Own Codex static configuration, instruction override and fallback precedence, byte budgets, Skill discovery, TaskSource and isolated sessions inside this package.
- Never import sibling Agent packages or Evaluation. Revise the plugin revision when Codex native behavior changes.

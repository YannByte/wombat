# Claude Code agent instructions

Follow [Agent instructions](../AGENTS.md) and [native static checks](../../../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md).

- Own Claude Code settings precedence, combined instruction discovery, native `@` imports, Hook and permission declarations, Skill discovery and TaskSource inside this package.
- Never import sibling Agent packages or Evaluation. Revise the plugin revision when Claude Code native behavior changes.

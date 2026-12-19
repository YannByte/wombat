# DeepSeek Harness agent instructions

Follow [Agent instructions](../AGENTS.md), [native static checks](../../../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md) and [DSH execution](../../../docs/decisions/proposed/architecture/2026-12-19-dsh-execution.en.md).

- Own DSH project root resolution, instruction chains, byte budgets, bundle patches, Skill validation and precedence, TaskSource and isolated Headless execution inside this package.
- Never import sibling Agent packages or Evaluation. Keep static checks independent of execution sessions.

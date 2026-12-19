# Environment instructions

Follow [plugin boundaries](../AGENTS.md) and the [execution environment decision](../../docs/decisions/proposed/architecture/2026-12-19-execution-environment.en.md).

- Expose preflight and preparation separately through Runtime contracts. Keep executable paths and live capabilities out of plans.
- Verify effective grants before dispatch. Never import an Agent, Executor or Evaluation implementation.

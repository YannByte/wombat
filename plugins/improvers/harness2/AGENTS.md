# Harness² instructions

Follow [plugin instructions](../../AGENTS.md) and [exploration policy](../../../docs/decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md).

- Orchestrate Propose, Probe and Compose from immutable history and available budget. Improvement owns dispatch, eligibility, selection and stopping.
- Keep model access, storage and target writes outside the strategy. Check insufficient budget, composition and inconclusive evidence.
- Own directions, strategy, pool checkpoints, role instructions and reply validation. Nominate only registered attempts or deliveries.

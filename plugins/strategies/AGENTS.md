# Strategy instructions

Follow [plugin instructions](../AGENTS.md) and [exploration policy](../../docs/decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md).

- Suggest the next batch from immutable history and available budget. Improvement owns dispatch, eligibility, selection and stopping.
- Keep model access, storage and target writes outside the strategy. Check insufficient budget, composition and inconclusive evidence.
- Register sequential and parallel composition strategies independently. Return proposed methods, starting revisions and evidence references or a reason to stop.

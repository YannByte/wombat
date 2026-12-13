# Evaluator instructions

Follow [plugin instructions](../AGENTS.md) and [Assessment rules](../../docs/decisions/proposed/architecture/2026-12-13-evaluation-model.en.md).

- Use only authorized evidence and the frozen criteria. Keep deterministic checks, content review and anonymous comparison distinct. Evaluation owns assessments and comparison records.
- Preserve missing evidence and interrupted reviews. Check invalid output, repeated cancellation and anonymity gaps.
- Register each assessment method independently. Deterministic checks require no model. Evaluation selects the methods, order and aggregation rules.
- Return verdicts and new attempts. Never edit Trial records. Evaluation validates and commits the results.

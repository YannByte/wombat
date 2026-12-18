# Evaluator instructions

Follow the [Assessment rules](../../docs/decisions/proposed/architecture/2026-12-13-evaluation-model.en.md).

- Register deterministic checks, content review and anonymous comparison independently. Deterministic checks require no model. Evaluation selects methods, order and aggregation.
- Use only authorized evidence and frozen criteria. Return verdicts and new attempts. Never edit Trials. Evaluation validates results and commits assessments and comparisons.
- Preserve evidence gaps and interrupted reviews. Test invalid output, repeated cancellation and loss of anonymity.

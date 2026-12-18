# Executor instructions

Follow [Trial execution](../../docs/decisions/proposed/architecture/2026-12-13-evaluation-model.en.md).

- Verify frozen inputs and prepare isolated copies. Keep baseline and candidate sessions separate. Preserve the selected Agent, model and permission profile.
- Obtain sessions from the injected execution Agent. Let it handle native invocation. Keep providers out of the execution context.
- Seal actual conditions, outputs and execution evidence before cleanup. Return them to Evaluation without judgments or revision choices. Check cancellation and condition drift.

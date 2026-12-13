# Executor instructions

Follow [plugin instructions](../AGENTS.md) and [Trial execution](../../docs/decisions/proposed/architecture/2026-12-13-evaluation-model.en.md).

- Obtain sessions directly from the injected execution Agent. Keep providers out of the execution context.
- Consume only the selected Agent capabilities and frozen inputs. Keep baseline and candidate sessions isolated. Never substitute another Agent, model or permission profile.
- Return execution evidence to Evaluation. Leave judgments and revision choices to their owners. Check cancellation and condition drift.
- Prepare the isolated copy and verify frozen inputs. Delegate native invocation to the selected Agent. Preserve evidence of actual conditions.

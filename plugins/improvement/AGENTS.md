# Improvement instructions

Follow [plugin instructions](../AGENTS.md) and the [Improvement contract](../../docs/decisions/proposed/architecture/2026-12-14-improvement-contract.en.md).

- Own Exploration, Attempt and optional Selection. Bind one Improver per exploration. Let it interpret options, cursors and annotations.
- Give the method authorized operations and evidence references. Use Workspace for revisions, Rules for optional checks and Evaluation for trials and assessment. Separate proposal sessions from trials.
- Reserve budget before dispatch. Record operation IDs, settle each child once and resume from committed references. Keep reads independent of method availability.
- Check ownership and eligibility before selection or verification. Seal selection before external scoring or reflection. Keep writes and scoring with their owners.
- Test baseline retention, interrupted selection, duplicate submissions and time exhaustion. Static fixes cannot prove task quality gains.

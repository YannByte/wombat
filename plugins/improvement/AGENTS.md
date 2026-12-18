# Improvement instructions

Follow [the minimal Improvement contract](../../docs/decisions/proposed/architecture/2026-12-14-improvement-contract.en.md).

- Own Exploration, Attempt and optional Selection. Bind one Improver per run. Leave scheduling policy, options, cursor interpretation and annotations to the method. Reads must work without it.
- Grant limited operations and evidence references. Request revisions from Workspace, optional checks from Rules and trials or assessments from Evaluation. Separate proposal sessions from execution.
- Reserve budget before dispatch. Record operation IDs, settle each child once and resume from committed references.
- Check ownership and eligibility before verification or selection. Seal results before external scoring or reflection. Delivery grants no write approval.
- Test a method without selection, baseline retention, interrupted selection, duplicate submissions and exhausted budgets.

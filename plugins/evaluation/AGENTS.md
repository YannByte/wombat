# Evaluation instructions

Follow [the Evaluation model](../../docs/decisions/proposed/architecture/2026-12-13-evaluation-model.en.md).

- Use Runtime, protocol and public Workspace read ports. Keep proposals, selection and dependencies on Improvement or Rules out of Evaluation.
- Freeze inputs, versions, allowed differences, criteria, repetitions and bindings. Verify required static evidence against the plan. Reject bare pass flags.
- Separate execution from assessment for every caller. Bind Executor only for new trials. Queries need no grading. Rescore verified evidence with selected Evaluators only.
- Preserve Trial identity on assessment retries. Rescoring creates a new Assessment. Rerunning creates new Trials. Resume incomplete review without repeating execution.
- Test missing coverage versus zero, paired repetitions and equal Case weights.

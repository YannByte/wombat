# Evaluate a task and review lessons

Discover the Harness request and result schemas with `wombat system api harness --output-schema --json`. Send approved requests to `wombat system call --json` on standard input.

## Compare a task

When the user wants evidence of task improvement, confirm the task prompt, workspace files, expected behavior, behavior to preserve, and execution budget. Call `evaluation_plan` with the exact candidate revision and host. Keep acceptance criteria and reference answers out of the prompt and executor files.

Show the planned sessions and any capability gap. For a ready plan, execute `evaluation_run` with a request ID. Use `evaluation_status` to inspect progress and evidence. With user authorization, use `evaluation_resume` for an interrupted run or `evaluation_rerun` for a new run. Use a fresh request ID for each distinct action. Present baseline and candidate outcomes, incomplete evidence, and recovered trials. If the user adopts a verified candidate, include the candidate trial reference in `change_apply`.

## Explore alternatives

Use direct Check repairs for deterministic defects. For an existing revision, use the comparison above. For open exploration, agree on a single target, task, improvement and preservation criteria, selected evidence, and round, session and time limits. Confirm which files, excerpts and generated text may go to the model. Keep the correction source separate from executor files.

Use `evaluation_plan` in `baseline` mode with `exploration`. Request `invariant` for a process failure or `domain-specific` with a correction line, or both. Use `content` for a rubric on a text artifact and optional `blind` for quality preferences. Run the baseline first. Pass `run.baseline` as `baseline` to `exploration_run` with a request ID. Inspect `exploration_status` and each candidate's `evaluation_status`. Show gaps, regressions and qualifying revisions. Keep the baseline if none qualify. Never substitute blind preference for required evidence.

For another authorized round, pass an eligible prior trial as `startFrom` with a reason and fresh request ID. Review the exact diff and include the selected trial as `verification` when reselecting or applying. Confirm each separately. Use `reflection` for a selected correction or trial when requested. Present hypotheses as proposals for review.

For Claude Code text trials, select `CLAUDE.md` or `.claude/skills/<name>/SKILL.md` and use `answer.txt` as the deliverable. Explain the explicit text input and lack of tool access. Do not claim command evidence or automatic activation. Use `change_recheck` with a receipt to check the applied file separately from behavior.

## Review lessons

Use `reflection` with explicit feedback and optional alternative trials from the same baseline. Review the original and rejected revisions, criterion evidence, and individual effects. Retrieve a saved analysis with `reflection_review`. Keep uncertain effects as analysis. For a convention cite the approved correction. For an observation cite the verified candidate and improvement criterion.

Use `lesson_propose` for a scoped practice. Show its source, topic, task key, target, dependencies, counterexample and invalidation conditions with `lesson_review`. Obtain separate user confirmation of the exact lesson revision before `lesson_confirm`. Never infer permission from change application. Use `lesson_suspend` if the user withdraws a practice.

For later tasks use `lesson_query` with the exact workspace, host, task key and target. Resolve conflicts with the user. Respect current instructions and skip irrelevant lessons. Include only selected confirmed revisions in the plan. Distinguish references from actual `lessonUses`. Use `lesson_holdout` to compare candidates generated without and with one lesson on independent material under matching criteria. Report proposal differences separately from observed outcomes.

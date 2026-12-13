# Check, revise, and verify the workspace

1. Discover the request and result schemas with `wombat system api harness --output-schema --json`. Send `{"method":"harness","params":{"action":"check","project":"/absolute/workspace"}}` to `wombat system call --json` on standard input. Check discovers DSH from the workspace and includes its root `skills/` as a source directory. Supply `configurationAgents`, the working directory, known versions, required entries, or task observations when the user selects them. Use `sourceSkillRoots` for additional project-relative Skill directories.
2. Present issues with source and line. Use `summary` and `coverage` to report the checked scope, counts, exclusions, and scan limits. Use `check_findings` with `project`, `checkId`, and a path, rule, or status to narrow the results. Use `findingId` to get evidence for one finding. Use the local report for audit and keep Agent context focused on the current finding. Treat static declarations as configuration evidence. Use independent Agent observations for registration, trust, actual loading, and effective permission claims.
3. If a finding includes a `changeId`, call `change_review` and show the proposed diff and its scope. After user authorization, use `change_apply` with the reviewed `changeId`, `revision`, and `activationVersion`. Keep the receipt. A conflict requires a fresh check and review.
4. Use `recheck` with `project` and the original `checkId` and, for a focused recheck, its `findingId`. Report the matched outcome or the reason correspondence could not be confirmed. Use `change_undo` with the receipt only when authorized.

## Revise a candidate

Use `propose` for a user-selected workspace instruction or `SKILL.md` with the project path, relative target, original SHA-256 or null for an absent file, full proposed content, and the goal. To revise a saved candidate, send its `changeId`, the active `activationVersion`, and the revised content to `propose`. Include any companion instructions or Skills in `additionalFiles` on the first proposal. For a read-only candidate check pass `project` and `candidate` containing `changeId` and `revision` to `check`. Use `change_review` to show the complete diff and every affected file. Check `files[].written` after interruption before resuming or undoing a partial write.

When the user confirms a return to an earlier revision supported by Check evidence, send `change_reselect` with the candidate's `changeId`, target `revision`, current `activationVersion`, reason, and a request ID. Review and confirm application for the current activation. Keep the returned receipt for any authorized undo.

## Verify discovery and activation

Use `skill_evaluate` for a reviewed workspace Skill candidate. Supply its `changeId`, exact `revision`, and `agent`. Use `files` for the task's relevant workspace instructions, competing Skills, and resources in native locations. Omit `cases` for discovery alone.

Before starting model sessions, agree on the prompts, expected activation, selected files, and fixed model. Use natural `positive` and `negative` cases and a separate `explicit` case. For description tuning, keep `descriptionOnly` enabled, start with `development` cases, and reserve independent `holdout` cases for the selected revision. Compare the baseline and candidate outcomes by case. Report missing native evidence as unconfirmed and review task outputs separately.

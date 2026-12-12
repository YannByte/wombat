# Check and recheck the workspace

1. Discover the request and result schemas with `wombat system api harness --output-schema --json`. Send `{"method":"harness","params":{"action":"check","project":"/absolute/workspace"}}` to `wombat system call --json` on standard input. Check discovers DSH from the workspace and includes its root `skills/` as a source directory. Supply `configurationHosts`, the working directory, known versions, required entries, or task observations when the user selects them. Use `sourceSkillRoots` for additional project-relative Skill directories.
2. Present issues with source and line. Use `summary` and `coverage` to report the checked scope, counts, exclusions, and scan limits. Use `check_findings` with `checkId` and a path, rule, or status to narrow the results. Use `findingId` to get evidence for one finding. Use the local report for audit and keep Agent context focused on the current finding. Treat static declarations as configuration evidence. Use independent host observations for registration, trust, actual loading, and effective permission claims.
3. If a finding includes a `changeId`, call `change_review` and show the proposed diff and its scope. After user authorization, use `change_apply` with the reviewed `changeId`, `revision`, and `activationVersion`. Keep the receipt. A conflict requires a fresh check and review.
4. Use `recheck` with the original `checkId` and, for a focused recheck, its `findingId`. Report the matched outcome or the reason correspondence could not be confirmed. Use `change_undo` with the receipt only when authorized.

## Revise a candidate

Use `propose` for a user-selected workspace `SKILL.md` with the project path, relative target, original SHA-256 or null for an absent file, full proposed content, and the goal. To revise a saved candidate, send its `changeId`, the active `activationVersion`, and the revised content to `propose`. Use `change_review` to show the new diff.

When the user confirms a return to an earlier revision supported by Check evidence, send `change_reselect` with the candidate's `changeId`, target `revision`, current `activationVersion`, reason, and a request ID. Review and confirm application for the current activation. Keep the returned receipt for any authorized undo.

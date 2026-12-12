# Wombat CLI

[中文](cli.md) | English

## Check and improve the Harness

Run `wombat system api harness --output-schema --json` for the request and result contracts. Send a JSON object with `method: "harness"` and `params` to `wombat system call --json` on standard input.

Use `check` with the absolute project path. Check selects DSH when the project has a `.dsh` directory or declares DSH in `package.json`. Otherwise, Check defaults to Codex. Use `configurationHosts` to select `codex`, `claude-code`, or `dsh`. To revisit a finding, use `recheck` with the original `checkId` and optional `findingId`. For an offered fix, use the returned `changeId` to review the candidate.

Check returns a single bounded JSON summary. `summary.totals` covers the complete saved check. `summary.matched` and `summary.returned` describe the selected findings in this response. `truncated` refers to scan limits and `summary.coverage` gives counts for the complete coverage record. The local file at `summary.reportPath` contains the full findings and coverage, including files read and documents inspected.

Use `check_findings` with `checkId` and a project-relative `path`, `rule`, or `status` to query the saved results. By default, queries return confirmed issues and unconfirmed findings. Supply `findingId` to request the evidence for one finding. A whole-check `recheck` summarizes new, resolved, removed, open, and unmatched findings in `changes`.

Check finds project-root `skills/` as a source directory. Set `sourceSkillRoots` for additional project-relative directories such as `plugin/skills`. Source directories can contain one level of named Skill folders with a `SKILL.md`. DSH project discovery also checks `.dsh/skills/` and `.agents/skills/`, including flat Markdown Skills. The DSH-specific root takes precedence over the shared root for duplicate names. Review discovery roots and exclusions in `coverage`.

Check follows `package.json` `dsh.bundle.patch` to each declared patch file and checks its path and YAML list structure. Check reads embedded expressions as data. The report also covers the package's `scripts.check` entry and Markdown files in `prompts/` when the package declares that directory. DSH profile composition and effective loading require runtime evidence.

The checker resolves local Markdown references from the file that contains them, and follows links to materials that an explicit workflow step uses. Make checks inspect a single literal target in the configured working directory. Dynamic targets and uncertain working directories may be reported as `unconfirmed`. Checks read files without executing workflows.

[Plugin guide](plugin.en.md) describes scope and review. [CLI reference](../reference/cli.en.md) owns limits and exit status.

## Review and apply a candidate

Use `change_review` with `changeId` to view the active revision. Supply a `revision` to view a historical diff. After confirmation, pass the reviewed `changeId`, `revision`, and `activationVersion` to `change_apply`. To undo, use `change_undo` with the `receiptId` from application. Writes check target and dependency versions. Undo checks the applied content to preserve later user edits.

Use `propose` for a single workspace `SKILL.md`. Supply the absolute `project`, relative `path`, original file SHA-256 as `expectedSha256`, full `content`, and the `goal`. For a new file, use `expectedSha256: null`. To revise an existing candidate, supply `changeId`, the current `activationVersion`, and new `content` to `propose`. Review the saved diff. Discovery, loading, and task outcomes each require applicable evidence.

After confirmation, use `change_reselect` to select an earlier revision within the same change that has Check evidence. Supply `changeId`, the target `revision`, current `activationVersion`, `reason`, and `requestId`. Confirm application again and use the new activation version. Resending the same reselection request returns its switch result.

## Verify Skill candidate discovery and activation

Use `skill_evaluate` with the candidate's `changeId`, `revision`, and target `host`. Place the candidate in the host's native layout, such as `.agents/skills/<name>/SKILL.md` for Codex. Use project-relative `files` to include relevant instructions, competing Skills, and resources from the selected task. Both copies use the same selected snapshot. The baseline omits a new Skill or uses the original content of an existing Skill.

Omit `cases` to verify discovery alone. To run isolated Codex sessions, supply a fixed `model` and task cases. Use `positive` for expected matches, `negative` for similar requests outside the Skill's scope, and `explicit` to check direct selection. Set `descriptionOnly` to `true` to compare descriptions with the Skill body unchanged. Set `split` to `development` or `holdout`. Keep independent requests for holdout validation after you select a revision.

Results show static discovery, host discovery, and activation outcomes separately. Claude Code and DSH currently provide static discovery. Codex runtime checks require a usable model and native events. Cases with insufficient evidence return `unconfirmed`. See `reportPath` for the local report tied to the candidate revision. Reuse the development cases to compare a new revision and evaluate task outputs separately. See [privacy and local data](../reference/privacy.en.md) for the model session data scope.

## Installation and updates

Use `wombat --version`, `wombat system doctor --project PATH --json`, and `wombat system update --check` to check the installation. See the [installation guide](installation.en.md) for updates and recovery.

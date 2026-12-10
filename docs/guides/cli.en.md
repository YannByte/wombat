# Wombat CLI

[中文](cli.md) | English

## Check and improve the Harness

Run `wombat system api harness --output-schema --json` for the request and result contracts. Send a JSON object with `method: "harness"` and `params` to `wombat system call --json` on standard input.

Use `check` with the absolute project path and the selected `configurationHosts` (`codex` or `claude-code`). To revisit the same finding, use `recheck` with the original `checkId` and optional `findingId`. For an offered fix, use `change_review` with `changeId`, apply the approved revision with `change_apply`, or undo using the returned `receiptId` and `change_undo`.

Check returns a single bounded JSON summary. `summary.totals` covers the complete saved check. `summary.matched` and `summary.returned` describe the selected findings in this response. `truncated` refers to scan limits and `summary.coverage` gives counts for the complete coverage record. The local file at `summary.reportPath` contains the full findings and coverage, including files read and documents inspected.

Use `check_findings` with `checkId` and a project-relative `path`, `rule`, or `status` to query the saved results. By default, queries return confirmed issues and unconfirmed findings. Supply `findingId` to request the evidence for one finding. A whole-check `recheck` summarizes new, resolved, removed, open, and unmatched findings in `changes`.

Set `sourceSkillRoots` to project-relative directories such as `["skills", "plugin/skills"]` when the Skill sources are outside the host's discovery layout. Each directory can contain one level of named Skill folders with a `SKILL.md`. Review the Skill roots, exclusion previews, and limits in `coverage`. A source match provides static evidence. Use host observations to verify installation or loading.

The checker resolves local Markdown references from the file that contains them, and follows links to materials that an explicit workflow step uses. Make checks inspect a single literal target in the configured working directory. Dynamic targets and uncertain working directories may be reported as `unconfirmed`. Checks read files without executing workflows.

For a controlled Codex comparison, use `trial_plan`, `trial_run`, and `trial_status`. The recommended candidate provides a change identifier for the same review and application flow. Use `trial_verify` to check loading after application.

[Plugin guide](plugin.en.md) describes scope and review. [CLI reference](../reference/cli.en.md) owns limits and exit status.

## Installation and updates

Use `wombat --version`, `wombat system doctor --project PATH --json`, and `wombat system update --check` to check the installation. See the [installation guide](installation.en.md) for updates and recovery.

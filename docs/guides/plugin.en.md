# Improve workspace instructions

[中文](plugin.md) | English

## Check the workspace

Ask `$wombat:wombat` to check the current Codex or Claude Code workspace. The check reports locations and evidence for instructions, Skills, hooks, and workflow references in scope. Review any proposed diff before authorizing application and recheck the finding afterward. Actual loading and effective permissions require host evidence.

<a id="harness-trial"></a>

<a id="harness-workflow"></a>

## Run a trial

Install the [plugin](installation.en.md). On macOS arm64, open a workspace with a root `AGENTS.md` in a new Codex conversation. Call `$wombat:wombat` with a task, the behavior to improve and preserve, and selected text files. You can supply a new task or an excerpt from a previous one.

Review the scope, checks, and number of sessions. The trial compares four runs under matched conditions. It runs the original, a workflow candidate, a domain candidate, and a composition. Two additional sessions propose and compose changes. An exact command check observes a successful execution event. A file check compares actual output.

Review the diff and check results before authorizing application. Verify loading in a fresh session after the write. Use the application receipt to undo. If project files changed, review the conflict before continuing.

## Troubleshoot the plugin

Run `wombat system doctor --json` for installation or discovery issues. See [installation](installation.en.md) for recovery and [privacy](../reference/privacy.en.md) for trial data.

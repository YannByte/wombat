# Improve workspace instructions

[中文](plugin.md) | English

## Check the workspace

Ask `$wombat:wombat` to check the current Codex or Claude Code workspace. The check reports locations and evidence for instructions, Skills, hooks, and workflow references in scope. Review any proposed diff before authorizing application and recheck the finding afterward. Actual loading and effective permissions require host evidence.

## Review and apply a revision

Ask the main Skill to show the exact candidate diff. Confirm application and keep the receipt. On conflict, read the current file and review the change again. Use the receipt to undo an applied change. See [CLI guide](cli.en.md) for the requests.

## Troubleshoot the plugin

Run `wombat system doctor --json` for installation or discovery issues. See [installation](installation.en.md) for recovery and [privacy](../reference/privacy.en.md) for local data.

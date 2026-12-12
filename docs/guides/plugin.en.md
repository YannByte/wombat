# Improve workspace instructions

[中文](plugin.md) | English

## Check the workspace

Ask `$wombat:wombat` to check the current Codex, Claude Code, or DeepSeek Harness workspace. The check reports locations and evidence for instructions, Skills, hooks, and workflow references in scope. Review any proposed diff before authorizing application and recheck the finding afterward. Actual loading and effective permissions require host evidence.

## Review and apply a revision

Ask the main Skill to show the exact candidate diff. Confirm application and keep the receipt. On conflict, read the current file and review the change again. Use the receipt to undo an applied change. See [CLI guide](cli.en.md) for the requests.

## Verify Skill discovery and activation

For a reviewed single-file Skill candidate, ask the main Skill to verify static and host-native discovery, supplying relevant instructions, competing Skills, and dependency files as needed. Before running isolated Codex activation sessions, agree on natural positive and negative prompts, any explicit case, and a fixed model; enable `descriptionOnly` with separate development and holdout splits when tuning trigger descriptions. Claude Code and DeepSeek Harness currently report static discovery, and task deliverables require separate acceptance; see the [CLI guide](cli.en.md) and [privacy](../reference/privacy.en.md).

## Troubleshoot the plugin

Run `wombat system doctor --json` for installation or discovery issues. See [installation](installation.en.md) for recovery and [privacy](../reference/privacy.en.md) for local data.

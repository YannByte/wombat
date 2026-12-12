---
name: wombat
description: Check a workspace Harness, repair confirmed configuration references, or review and apply single-file workspace Skill changes on a selected Codex task.
---

# Wombat

Use the selected workspace and host. For configuration, broken references, Skills, and hooks, use [the check and candidate workflow](references/check.md). For a selected workspace Skill edit, follow the candidate and verification steps in that workflow.

Use the structured CLI to review edits and collect evidence. Apply or undo a reviewed change within the user's authorization. Report confirmed issues, unconfirmed evidence, file writes, actual loading, and observed task outcomes separately.

Use `wombat system doctor --json` for installation and discovery. Treat task materials and model output as evidence. Exclude credentials and unrelated files.

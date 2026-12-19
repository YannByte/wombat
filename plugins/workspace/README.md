# Workspace

English | [中文](README.zh-CN.md)

Workspace owns assets, candidate revisions, writes and receipts. Static checks use read-only facts from the workspace. Evaluation owns trial evidence. Improvement owns proposals and selections. Review the change state before retrying a write after a process exit.

Writes to the same workspace are serialized. Before apply or undo, Workspace verifies the revision and file fingerprints and saves the write intent. After interruption, it checks the actual content to recover or report a conflict. In the [local data directory](../../docs/reference/privacy.en.md), each workspace keeps checks, change receipts, evaluations, explorations, and lesson decisions in `workspace.db`. Full revisions and trial evidence stay in `artifacts/revisions/` and `artifacts/trials/`. Editable Case and Suite definitions use YAML. Lessons use Markdown. Frozen inputs and definitions live in `artifacts/snapshots/`.

Wombat stores lessons per workspace and records proposal and confirmation separately. It identifies components by line. Reuse requires a single added or replaced line with an isolated effect. Before evaluation, Workspace reads the original revision again and checks dependencies and artifact fingerprints. Undo, suspension, or invalid evidence prevents subsequent reuse.

Agent adapters provide static facts and native observations. See the [CLI guide](../../docs/guides/cli.en.md) for Agent coverage, the [protocol](../../protocol/README.md) for public fields, and [module instructions](../AGENTS.md) for development.

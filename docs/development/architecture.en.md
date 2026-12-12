# Wombat architecture

[中文](architecture.md) | English

Wombat serves one workspace Harness improvement workflow through a CLI and one Codex Skill.

| Module | Responsibility |
|---|---|
| `client/` | Rule evaluation, candidate revisions, application and undo, public contracts, and host discovery |
| `cli/` | Help, input limits, JSON, exit status, and installation operations |
| `plugin/` | Guide checks and candidate review, and initiate authorized actions |

TypeScript stores Check evidence, candidate revisions, and application receipts. Application checks the active revision and file preconditions. Undo checks the content written by the application receipt.

See the [delivery workflow](workflow.en.md) for engineering checks and the [proposal](../decisions/proposed/product/2026-11-20-harness-improvement.en.md) for remaining acceptance.

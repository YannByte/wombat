# Wombat architecture

[中文](architecture.md) | English

Wombat improves the current workspace Harness through a modular TypeScript application with one CLI and one Codex Skill.

| Module | Responsibility |
|---|---|
| `protocol/` | Owns public request and response contracts, generated types, schemas and validators, errors and shared display messages. Its runtime code has no package or Node dependencies. |
| `engine/` | Coordinates checks, candidate revisions, writes and Skill evaluations. Hosts and infrastructure provide native observations, local storage, workspace locking and subprocess handling. |
| `cli/` | Owns help, input limits, JSON, exit status and installation commands. It uses public engine and protocol entries. |
| `plugin/` | Ships one main Skill that guides checks, evaluation and review, then initiates authorized operations. |

The application layer exchanges public commands and stable references with Check, Change, Evaluation, and Lesson. It provides Check with a candidate creation callback, provides Change with a Check evidence lookup, and supplies Evaluation with the exact candidate revision and host capabilities. Lesson checks sources and component fingerprints. The application provides exact lesson revisions to proposal sessions and evaluation plans. The domains use host ports and shared infrastructure. Codex native observations and the static layouts for Codex, Claude Code and DSH live under the host adapters.

Check evidence, revisions, evaluation reports, receipts, reflections, and lesson revisions remain in local Wombat storage. Application checks the active revision and file preconditions. Undo checks the content written by the receipt. See the [delivery workflow](workflow.en.md) for source and delivery checks and the [RSI framework design](../decisions/proposed/architecture/2026-12-11-harness-rsi-framework-design.en.md) for evaluation and lesson design.

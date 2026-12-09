# Wombat architecture

[中文](architecture.md) | English

Wombat serves one workspace Harness improvement workflow through a CLI and one Codex Skill.

| Module | Responsibility |
|---|---|
| `client/` | Trial state, rule evaluation, application and undo, public contracts, and the isolated Codex host |
| `cli/` | Help, input limits, JSON, exit status, and installation operations |
| `plugin/` | Select task materials, guide trial review, and initiate authorized actions |

A trial freezes selected inputs and check conditions. The host runs isolated sessions and collects evidence. The TypeScript state module validates and persists results. A reviewed change can be applied or undone against its version. Loading and task behavior have separate evidence.

See the [delivery workflow](workflow.en.md) for engineering checks and the [proposal](../decisions/proposed/product/2026-11-20-harness-improvement.en.md) for remaining acceptance.

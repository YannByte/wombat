---
name: wombat-dev
description: Design or implement Wombat changes in this repository. Use for architecture decisions, module boundaries, feature work, refactors, and bug fixes. Keep design requests within their requested scope.
---

# Wombat development

Read the [repository instructions](../../../AGENTS.md) and [Wombat architecture](../../../docs/development/architecture.en.md). Identify the user's goal, the behavior to preserve, and the module responsible. Check scoped instructions and the affected module README. Use source and tests to establish what works today.

## Choose the requested outcome

- **Discuss a design.** Trace one request from entry to outcome. Compare options against the same constraints, explain failure behavior, and identify any open decision. Return the proposal in the conversation unless the user requested a record.
- **Record a decision.** Use [wombat-docs](../wombat-docs/SKILL.md) to maintain the rationale, alternatives, and acceptance in the owning decision. Update the architecture overview when an agreed boundary or flow changes. Distinguish pending implementation from shipped behavior. Stop after verifying the documents.
- **Implement a change.** Follow the [delivery workflow](../../../docs/development/workflow.en.md) within the implementation scope. For a bug, reproduce the failure and identify the first incorrect result. Change the responsible module, exercise the affected path, and verify the behavior to preserve. Local fixes need no new architecture record.

Approval of a design alone does not authorize implementation, dependency changes, or live trials. For review, commit, or release requests, use the corresponding [repository workflow](../../../AGENTS.md#read-by-task).

## Trace changed boundaries

- When changing exploration, use the [loop decision](../../../docs/decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md). Trace a candidate from proposal to selection. Identify who checks authorization, reserves budget, validates evidence, and records progress on interruption.
- When changing Agent capabilities or service lifetimes, use the [composition decision](../../../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md). Trace a supported operation and one missing capability through the same entry. Check which operations remain available and who releases request resources.

Use [wombat-verify](../wombat-verify/SKILL.md) for the actual changes. Report decisions, edits, observed behavior, and outstanding acceptance separately as applicable.

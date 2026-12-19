---
name: wombat-dev
description: Design or implement Wombat changes in this repository. Use for architecture decisions, module boundaries, feature work, refactors, and bug fixes. Keep design requests within their requested scope.
---

# Wombat development

Identify the requested outcome, responsible module and behavior to preserve. Follow [the instruction chain](../../../AGENTS.md#read-by-task) for each target. Start with the relevant source, tests and module README where available.

## Choose the requested outcome

- **Discuss a design.** Trace one request from entry to outcome. Compare options under the same constraints, explain failures and name open decisions. Respond in the conversation.
- **Record a decision.** Use [wombat-docs](../wombat-docs/SKILL.md). Keep choices, tradeoffs and acceptance in the owning decision. Document agreed boundaries in the architecture. Stop after verifying the requested documents.
- **Implement a change.** Use the relevant [code conventions](../../../docs/development/workflow.en.md#code-conventions). For a bug, reproduce the failure and find the first incorrect result. Fix the owner and exercise the affected and preserved paths. A local fix needs no new architecture record.

## When a boundary changes

Consult [Wombat architecture](../../../docs/development/architecture.en.md) to locate the owner. Read only the applicable decisions linked from its instructions. Trace both sides of a changed handoff.

- For improvement runs, consult [core plugin instructions](../../../plugins/AGENTS.md#core-plugins). Trace authorization, budget, evidence and recovery with a replaceable method. Check how a run ends without a Selection.
- For checks, deterministic repairs and Harness² proposal/composition policy, follow [replaceable implementation instructions](../../../plugins/AGENTS.md#replaceable-implementations). Follow [Evaluation instructions](../../../plugins/AGENTS.md#core-plugins) for trial and assessment behavior.
- For session changes, consult [Agent capabilities](../../../plugins/AGENTS.md#replaceable-implementations) and follow [Runtime lifetimes](../../../runtime/AGENTS.md). Trace a supported request and a missing capability through the same entry. Identify the resources released and operations still available.

Use [wombat-verify](../wombat-verify/SKILL.md) for the actual diff. Report observed behavior and outstanding acceptance separately.

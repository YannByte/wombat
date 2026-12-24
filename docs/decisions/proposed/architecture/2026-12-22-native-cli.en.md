# Decision Note: One command for terminals and Agents

[中文](2026-12-22-native-cli.md) | English

Status: proposed

## Problem

A user may want one command to complete diagnosis or improvement. A host Agent may already know the cause and have a draft. It may only need one piece of evidence or a way to register that draft. Running a full user command from the Skill can repeat a proposal, start an extra model or turn a suggestion into an instruction. A separate copy of professional prompts in the Skill can also lead to different judgments.

## Proposal

The [single CLI decision](../product/2026-12-24-single-cli.en.md) supersedes separate programs, protocols and dual installation tests. On-demand calls and permission checks remain.

Terminals, scripts and Agents use `wombat`. The CLI parses named commands and provides help, structured results and exit codes. Business plugins verify permissions, inputs and role replies. Conversation can explain or draft directly. Independent trials require frozen tasks and revisions. Record human ratings separately from host opinions. Business plugins retain internal operations.

### Five principles

1. The Skill guides entry. Business plugins supply expertise.
2. Each role has one source for its professional prompt. The current Agent, host subagents and independent sessions use the same revision when eligible.
3. Let the host complete work directly when it can. An explanation, a draft or an interpretation of an existing report can end the task.
4. The owning plugin always controls deterministic calculations, evidence checks and formal conclusions. Verify opinions from executors.
5. Plugins supply capabilities on demand. Reuse named operations (Operation) and role handoffs (Handoff). Extract only mechanisms that multiple plugins actually share.

## Alternatives considered

Separate host packaging and command protocols add version and recovery work. Embedding business rules in the Skill duplicates validation policy.

## Acceptance criteria

Verify the same result by project and short reference. Reject unauthorized delegation, wrong-role submissions, changed revisions and generic dispatch. Help and queries start no trial.

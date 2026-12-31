# Decision Note: Optional Wombat Skill for hosts

[中文](2026-12-22-agent-skill-delivery.md) | English

Status: proposed

## Problem

An Agent with shell access can call Wombat, but users must know its name first. Copying a prompt into each conversation can omit trigger conditions and authorization limits. The earlier host plugin made CLI installation depend on marketplace sources, caches and host versions. A broken unrelated source could block updates.

## Proposal

The Codex plugin and manual installation share one Skill. The plugin distributes instructions only. Install and update the CLI separately. This lets users start in a conversation and keeps the CLI independent of the marketplace. For a replay, use the original request and selected inputs for execution. Use later corrections for acceptance. Native import requires an explicit log. Never infer the current session or scan history.

The [single CLI decision](../product/2026-12-24-single-cli.en.md) makes the official Skill an optional guide to the shared CLI. Trigger and refusal rules remain.

Hosts with shell access can run the CLI directly. An optional Skill routes by intent and addresses the current request first. Without a named request, suggest help once only when there is specific evidence. Wait for consent. Stop suggesting after refusal. Obtain permission separately for independent delegation, application and undo.

## Alternatives considered

Separate host packaging and command protocols add version and recovery work. Embedding business rules in the Skill duplicates validation policy.

## Acceptance criteria

Test explicit selection, naming, implicit requests and negatives separately. Distinguish discovery, loading and completion. Explanations alone read no history. Missing capabilities never trigger automatic installation, host changes or model calls.

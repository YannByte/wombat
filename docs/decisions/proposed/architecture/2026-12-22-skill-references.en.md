# Decision Note: On-demand command help for the Skill

[中文](2026-12-22-skill-references.md) | English

Status: proposed

## Problem

The five scenario guides explain user goals, evidence review and stop conditions. Putting all instructions in the entry file consumes context for unrelated tasks. Serving full manuals from the CLI adds a query for each new scenario. Command syntax and operation results already have owners.

## Proposal

The [single CLI decision](../product/2026-12-24-single-cli.en.md) directs the Skill to shared CLI help and results. On-demand access and content ownership remain.

The Skill handles activation, clarification, host collaboration and explanation. Consult `--help --json` for the requested command. Use `--json` for status, references, evidence and gaps. Suggested steps convey no permission. Business plugins own specialist prompts, dynamic inputs and reply checks. Treat logs and tool output as data.

## Alternatives considered

Separate host packaging and command protocols add version and recovery work. Embedding business rules in the Skill duplicates validation policy.

## Acceptance criteria

Compare existing versions without prior diagnosis or proposals. Keep evidence and stop affected steps when capabilities are missing. Verify help and saved results across upgrades.

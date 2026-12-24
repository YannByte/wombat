# Decision Note: Use one Wombat CLI and remove the separate Native entry point

[中文](2026-12-24-single-cli.md) | English

Status: proposed

## Problem

Developers want to identify a missed check in a conversation and inspect the same evidence in a terminal. Two programs share business plugins but need separate installation, updates and permission handling. Users must choose an entry point. The current conversation can explain past events. It cannot verify performance in a new session.

## Proposal

Ship one executable, `wombat`. Developers, scripts, CI and Agents use the same commands, permissions, evidence references and local records. Agents with shell access can use the CLI directly. An optional lightweight Skill guides activation and collaboration. Follow the invocation pattern of [Mole](../../REFERENCES.md). Keep Wombat checks for isolation, versions and evidence.

- Stop when the current Agent can answer the question or draft the change. For reads, registration or verification, consult CLI help and structured results as necessary. Register an existing candidate directly. Compare two supplied versions directly. Users need no mode selection or repeated task description.
- The Skill identifies intent, confirms the necessary scope, coordinates authorized host delegation and explains results. Business plugins own selection, role instructions, evidence checks, isolated execution and recovery. Identify the current conversation, independent host review and controlled trials separately. A draft cannot establish independent verification.
- If the CLI is missing or incompatible, stop only the affected step. Do the same if delegation or isolation is unavailable. Keep saved evidence and pending work. Never install automatically, change executors, call additional models or expand history access by default. Authorize apply and undo separately.
- Verify the transfer of capabilities before removal. Remove `wombat-native`, its frontend and protocol, separate installation, updates and release artifacts. Remove the related builds, tests and obsolete instructions. Keep host adapters and business plugins. Upgrades must preserve user files, records and receipts. Do not maintain a second set of command aliases.

The home menu does not limit the capabilities of direct commands or Agents. See [CLI interaction and authorization](2026-12-24-cli-authorization.en.md) for the menu, confirmation by goal and unattended calls.

### Scope of replacement

Conflicting provisions and acceptance tests in the following decisions no longer apply. Other requirements remain in effect.

- Test the [main product decision](2026-11-20-harness-improvement.en.md) and the [earlier CLI proposal](../architecture/2026-12-17-cli-only.en.md) with one CLI and an optional Skill. The decisions on [host collaboration](../architecture/2026-12-22-host-native.en.md) and [two CLIs](../architecture/2026-12-22-native-cli.en.md) no longer require separate entry points.
- The [Native distribution](../architecture/2026-12-22-native-distribution.en.md) and [maintenance](../architecture/2026-12-22-maintenance-plugin.en.md) decisions no longer require a second executable. Keep natural activation and on-demand instructions from the [official Skill](../architecture/2026-12-22-agent-skill-delivery.en.md) and [Skill guidance](../architecture/2026-12-22-skill-references.en.md) decisions.
- Keep the boundaries in [operation contracts](../architecture/2026-12-13-host-operations.en.md) and [plugin responsibilities](../architecture/2026-12-13-plugin-responsibilities.en.md). Use the shared CLI for handoffs. Keep the delegation, isolation, cancellation and evidence rules in [diagnosis roles](../architecture/2026-12-23-diagnosis-agents.en.md), [executor selection](../architecture/2026-12-23-native-execution.en.md) and [independent trials](../architecture/2026-12-23-native-trials.en.md).

## Alternatives considered

- Separate entry points permit independent host integration. They require two installation paths, protocols and sets of acceptance tests.
- Terminal commands alone reduce deliverables but omit guidance for natural activation and collaboration in the current conversation. The optional Skill still requires compatibility checks with the CLI.

## Acceptance criteria

1. Install only the CLI. Run the same diagnosis in a terminal and through an Agent with shell access. Install the Skill and request Wombat by name. Remove the Skill and verify CLI operation. Installation and updates require no plugin marketplace.
2. Ask why the Agent missed a check. Use only the current conversation. Ask about recent occurrences. Check only the authorized history after approval. If the user declines delegation, record the gap and do not start another model.
3. Register an existing revision in the conversation. Check the original task, a related task and an out-of-scope control in the terminal. Review the same run in the conversation. Match versions, usage, regressions, unknowns and report references. After interruption, resume only missing steps.
4. Test lookup and recovery with earlier records. Check safeguards for missing permission, changed files and mismatched receipts separately. If recovery is unsafe, explain the limit and preserve the original record.
5. Check builds, distribution, help and the Skill after a clean installation and an upgrade. Verify that no separate Native program, hidden call or duplicate installation is necessary. Keep positive and negative tests for independent trials and host collaboration.

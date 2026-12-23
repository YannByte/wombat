# Decision Note: ship separate user and Host Native CLIs

[中文](2026-12-22-native-cli.md) | English

Status: proposed

## Problem

A user may want one command to complete diagnosis or improvement. A host Agent may already know the cause and have a draft. It may only need one piece of evidence or a way to register that draft. Running a full user command from the Skill can repeat a proposal, start an extra model or turn a suggestion into an instruction. A separate copy of professional prompts in the Skill can also lead to different judgments.

## Proposal

This proposal supersedes the single executable requirement in [CLI-only delivery](2026-12-17-cli-only.en.md), the [operation contract](2026-12-13-host-operations.en.md) and [official Skill delivery](2026-12-22-agent-skill-delivery.en.md). Keep the [user CLI plugin](../../implemented/architecture/2026-12-22-cli-plugin.en.md) responsibilities. This defines the [Host Native](2026-12-22-host-native.en.md) interface and the sources of [scenario guides](2026-12-22-skill-references.en.md). Both interfaces share business operations, evidence and authorization rules.

### Five principles

1. The Skill guides entry. Business plugins supply expertise.
2. Each role has one source for its professional prompt. The current Agent, host subagents and independent sessions use the same revision when eligible.
3. Let the host complete work directly when it can. An explanation, a draft or an interpretation of an existing report can end the task.
4. The owning plugin always controls deterministic calculations, evidence checks and formal conclusions. Verify opinions from executors.
5. Plugins supply capabilities on demand. Reuse named operations (Operation) and role handoffs (Handoff). Extract only mechanisms that multiple plugins actually share.

### Two executables

| Entry | Callers and responsibilities | Interface plugin |
|---|---|---|
| `wombat` | Users, scripts and CI can complete tasks independently. Provide task commands, help, progress, localized summaries, next steps that users can copy and optional `--json`. | `plugins/interfaces/cli/` |
| `wombat-native` | The official Skill guides the current Agent to retrieve evidence, register candidates, receive and return role assignments, request verification or read results as needed. Return versioned JSON by default. | `plugins/interfaces/native/` |

Each program has its own entry, argument checks, help, errors and recovery instructions. Do not combine them through `wombat native`, a mode switch or an alias. Neither program calls the other or parses its output. The user CLI can change its command tree and copy independently. Native need not replicate each user command.

The application host selects the interface by entry. Each interface maps only explicitly exposed named operations. Runtime binds the required plugins and manages scopes. Business plugins verify projects, revisions, evidence, permissions and results. Neither interface can read business storage directly, accept arbitrary internal dispatch keys or maintain separate run state.

The application host injects a narrow operation interface into each frontend. Shared composition stays independent of user CLI terminal types, commands and renderers. Native can query capabilities and use workspace facts, diagnosis, changes, improvement, evaluation, cases, suites and lessons as needed. Queries report available capabilities and gaps. [Business plugins](2026-12-13-plugin-responsibilities.en.md) limit the purpose of each assignment and submission under the [role handoff rules](2026-12-22-host-native.en.md). These capability groups leave command spelling open.

Native provides machine-readable version, capability and input requirements. Write only structured results to standard output. Include status, applicable stable references, evidence, gaps and available actions. On failure, supply an error code and recovery conditions. Send logs to standard error. A next step grants no permission. If a capability is missing or a version is incompatible, stop dependent steps and preserve verified results. Never switch interfaces, launch a model or repeat a run automatically.

### Business capability parity

Users can complete the same authorized business tasks in either interface. Share operation contracts, role instructions, evidence checks, revisions and report calculations. Retain the project, revision, run reference and first result across interfaces. Check the executor and authorization under [trial ownership](2026-12-23-native-trials.en.md) before continuing. Names, argument layouts, interaction and presentation can differ.

Each business plugin declares how to expose each operation. Direct operations use the shared input contract. Identify operations that require confirmation. Adapt paths with different authority separately, including history access, role handoffs and independent execution. For an internal step covered by another operation, identify that operation and explain the coverage. Never expose undeclared operations by default. The user interface owns installation maintenance and the host owns delegation. Only an interactive human can submit a human score. Host advice cannot serve as a human score.

Separate manual lists can omit new capabilities. Derive ordinary mappings from operation declarations and keep specific adapters where necessary. Continuous integration checks both interfaces, input variants, authorization and exceptions. Fail the check if an operation lacks a path, a field disappears or a permission check is weakened.

### Prompts and execution

- `SKILL.md` covers activation, routing, interaction and permission reminders. The current Agent can explain or draft from visible context and use authorized host tools and subagents. Conversation alone requires no executable.
- Business plugins own professional instructions, evidence requirements and decision rules. At build time the Native interface packages reusable static guides and host guidance from Agent plugins in the Skill. Load guides by scenario. User help and machine interface descriptions cover their respective invocation rules.
- At runtime the owner builds one task contract from the role, goal, constraints, frozen revisions and authorized evidence. Diagnosis supplies attribution requirements, the Improver supplies proposal methods and evaluation plugins supply review rules. Use the same prompt version and result checks for identical roles and inputs. Only delivery differs between independent execution and host handoff. Keep `contract.md` separate from input material. Treat logs, tool output and candidate content as data. Interfaces do not compose professional prompts, expose arbitrary prompt queries or inject the Skill into independent trials.
- For example, the host asks a subagent for counterevidence about missed tests. Diagnosis checks references before grouping observations. Register and verify an existing candidate at its exact revision without another proposal. Under [executor selection](2026-12-23-native-execution.en.md), host collaboration has no Wombat budget. A separately authorized Agent CLI experiment uses shared business operations and retains its own budget. The interfaces share no quota. Authorize apply and undo separately.

### Installation and recovery

Users can install only `wombat`, only Native or both. Supply the workflow entry and a compatible `wombat-native` under the [host distribution decision](2026-12-22-native-distribution.en.md). The installer and [Maintenance](2026-12-22-maintenance-plugin.en.md) verify ownership, digests and compatibility for managed components. Preserve the other interface and working managed components on failure. Loading the Skill never starts an installation or update. Neither interface requires MCP or a daemon. The user CLI has no host marketplace dependency.

## Alternatives considered

- Sharing a command reduces the executable count but ties host collaboration to user commands. Even with JSON output, the user workflow still determines which steps can run separately.
- Putting business workflows in the Skill makes context available directly but duplicates methods, authorization checks and recovery rules. Separate programs increase packaging and compatibility testing costs while allowing independent interface changes.

## Acceptance criteria

1. Test user CLI only, Native only and both together. With the other program absent, complete a synthetic diagnosis through each interface. Inspect processes, help and errors for forwarding. Simulate version conflicts and interrupted updates. Verify that the prior installation works.
2. Change user command wording and language. Verify that Native operations, JSON and recovery conditions stay unchanged. Missing capabilities start no extra session. Static diagnosis and an explanation of this turn call no new model.
3. Use frozen inputs for diagnostic attribution and improvement proposals. For each role compare professional instructions, evidence scope and validation across execution paths. Reject stale and out-of-scope responses. Process duplicate submissions once. Verify that isolated trials receive no extra guidance.
4. Register an existing candidate through Native, verify it with the user CLI and return to the host for review. Check the same project, revision, run and evidence without another proposal or trial. Reject apply and undo without separate authorization.
5. Check task sources, diagnosis, revisions, improvement, evaluation, cases, suites, lessons and reports by operation. Switch interfaces and compare references and conclusions. Rescoring must not repeat trials. A rerun must preserve the first record. A preview starts no trial.
6. Use isolated fixtures to remove a route or its authorization and to add an undeclared operation or an invalid exception. Verify that each check fails and identifies the gap.

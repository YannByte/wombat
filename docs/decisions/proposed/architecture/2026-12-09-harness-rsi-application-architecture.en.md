# Decision Note: Workspace Harness RSI application architecture

[中文](2026-12-09-harness-rsi-application-architecture.md) | English

Status: proposed

## Problem

The current application is organized around Codex trials. The structured entry binds requests, responses, and state to a trial. Applying and undoing changes require an existing trial record. Configuration checks, Skill creation and updates, and controlled Harness improvement must each start independently and apply workspace changes under the same rules. The system must also retain evidence of how results inform later improvements.

## Proposal

Wombat uses TypeScript and Node.js for a local modular monolith with one Codex plugin and one CLI. Rules, state, and application orchestration communicate through typed in-process interfaces. The selected host runs model sessions. The CLI bounds the scope, duration, and output of host subprocesses. Keep workspace records and task artifacts local. The first release requires no daemon.

### Module boundaries

| Module | Location and responsibility |
|---|---|
| Plugin and CLI | `plugin/` provides one main Skill, routes user intent to the three use cases, and presents review results. `cli/` owns structured access, protocol discovery, rendering, and exit status. |
| Application orchestration | `client/src/node/` orchestrates configuration checks, Skill creation and updates, and controlled Harness improvement separately. It owns call order, cancellation, budget, and process lifetime. |
| Host adapters and task execution | TypeScript owns file discovery, host capability detection, configuration and session observations, and isolated execution. Declare read-only discovery, load observation, and isolated execution as separate capabilities. Report missing capabilities or evidence for unqualified versions or platforms. |
| Rules and evaluation | The TypeScript domain modules own rule applicability, fact evaluation, and comparison verdicts. Follow the [rule catalog domain model](2026-12-09-harness-rule-catalog.en.md). Rules receive only required facts. Editor sessions and evaluated tasks cannot change independent acceptance conditions. |
| Changes and local state | TypeScript owns proposal revisions, workspace writes and undo, persistence, and recovery. The three use cases write to the real workspace through the same module. |
| Evidence and lessons | TypeScript collects evidence, manages record versions and references, and extracts lessons through the host. Later use cases select lessons by workspace and task conditions and record which candidate, verdict, or check each lesson influenced. |

### Multiple hosts

A use case distinguishes three roles. The entry sends the request and presents results. The configuration host determines which settings to inspect and where they apply. The execution host runs candidate editing or task verification sessions. The entry does not determine the host. The call protocol supports explicit configuration and execution host selection. Plans record the resolved host, version, and working directory. Configuration checks require no execution host. Editing and verification can use different hosts. Records bind each to its own session. Within a comparison, the baseline and candidate use the same execution host and version. Verify and report shared changes separately for each host.

| Integration capability | Boundary |
|---|---|
| Invocation entry | The Codex Skill, Claude Code, or DSH can start a use case through the same structured CLI. An entry adapter passes requests, presents review, and conveys confirmation. When the entry and workspace are separate, call the CLI through a user-authorized local execution channel. |
| Configuration discovery and observation | The host adapter converts native instructions, Skills, hooks, configuration sources, and scopes into facts with provenance. It also supplies available load observations. Shared rules judge those facts. The adapter owns host-specific discovery and precedence. |
| Isolated task execution | The host adapter starts isolated sessions, handles cancellation and cleanup, and returns actual loading, events, and deliverables. Shared orchestration owns snapshots, comparison plans, independent checks, budgets, and change receipts. |

Qualify host capabilities separately by version and platform. Start Claude Code with configuration checks, then verify Skill loading and triggering, then qualify isolated comparison. DSH can start as an invocation entry and use an already qualified execution host. If DSH later handles discovery or task execution, qualify each capability against available observations. Without a read-only source, keep the status unconfirmed. If isolation or required load evidence cannot be established, retain supported checks and report which capability the trial lacks.

### Command layers and multiple-host invocation

Organize actions by use case and keep the existing structured entry. Keep one main Skill for conversation. The entry adapter translates user intent into structured actions. Automations and other clients call the `harness` method through `wombat system call --json`. Deliver the first release through the conversation and structured entries. Add direct terminal shortcuts when needed, using wrappers around the same contract.

| Command group | Public actions | Subject |
|---|---|---|
| Configuration checks | `check`, `check_findings`, `recheck` | Workspace scope, original check record or finding |
| Skill creation and updates | `skill_propose`, `skill_verify` | Selected task evidence, Skill candidate revision |
| Controlled Harness improvement | `trial_plan`, `trial_run`, `trial_status`, `trial_verify` | Task case, baseline, candidate, and execution host |
| Shared changes | `change_review`, `change_apply`, `change_undo` | Change proposal and specific revision, or application receipt |

`check` returns a report summary in one call. See the [Check output decision](2026-12-10-check-output-contract.en.md) for the complete record and on-demand evidence. It requires no trial plan by default. `recheck` checks whether the original issue is resolved. `skill_verify` verifies discovery, triggering, and the independent task deliverable. A trial plan lets users review execution scope, checks, and budget. Codex, Claude Code, and DSH use the same actions. Select the configuration and execution hosts in the request as applicable and report missing capabilities through the contract. Entry adapters use the shared commands and keep invocation separate from host selection.

Clients discover current actions and result contracts through the structured API. The new release uses a new trial storage namespace and requires a fresh plan.

### Interfaces and data ownership

Keep `wombat system call --json` and the `harness` method. Checks and rechecks, Skill candidate generation and verification, trial planning and execution, and change application and undo have distinct actions and result types. Generate types, JSON Schema, and validators from TypeScript contract definitions. The CLI distinguishes findings from execution failures. Only application orchestration calls internal state operations.

| Record | Contents and ownership |
|---|---|
| Workspace and snapshot | Workspace identity, working directory, host and version, and selected Harness files with fingerprints. A snapshot binds a check or task. Actual loading has separate host evidence. |
| Check record | Scope, rule revisions, subject identities, evidence, and results. The complete record supports evidence queries, repairs, and rechecks. |
| Task and trial | Task requirements, selected material, independent checks, behavior to preserve, execution conditions, baseline, candidates, and per-run results. Store large artifacts separately and attach bounded references. |
| Change proposal and receipt | Workspace, source, expected file versions, diff, evidence references, and revision. A receipt records fingerprints before and after writing and the application or undo state. |
| Lesson | Applicability, effective practice, counterexamples, evidence references, and invalidation conditions. Record the reference in a later plan and the decision it changed. Distinguish retrieval from use. |

Keep persistent records under a versioned namespace in the existing local data directory. Version storage and the public protocol independently. The first slice supports single-file changes. A workspace lock coordinates Wombat processes. The trial state module uses bundled Node SQLite for a lock that releases on process exit. Business state and write intent use JSON. Verify the reviewed revision and target fingerprint, save write intent, replace the target, and commit state. After interruption, recover from the file fingerprint or report a conflict. Undo verifies the applied fingerprint and preserves later user edits.

### Workflows and feedback

1. **Configuration checks.** Discover components and references, collect required facts per rule and subject, and evaluate them in a batch in the same process. The default check makes no model calls and runs no project scripts or hooks. Return a change proposal when the repair is known. After application, collect facts again and recheck the original subject and rule revision.
2. **Skill creation and updates.** Read user-selected task evidence and a few applicable lessons. An editor session generates one candidate diff. Check its metadata and references, then use a fresh isolated session to observe discovery, triggering, and an independent task deliverable. Review and apply through the shared change path. Store active Skills separately from source evidence and lessons.
3. **Controlled Harness improvement.** Bind the task, snapshot, host, model, permissions, independent checks, and budget. An existing candidate can use a baseline and candidate comparison. Exploration can reuse the baseline, two candidates, and composition plan. Use an independent copy for each run and collect actual deliverables. The outer evaluator checks improvement and regressions. Candidates use the shared change path.
4. **Feedback.** Retain evidence and applicability for accepted and rejected changes. A later task case, Skill update, or trial plan records which lesson changed a decision. Suggestions for rules start as candidates and ship after review and fixture acceptance.

### Migration boundary

On delivery, this decision supersedes the trial-specific write design in the [Harness improvement proposal](../product/2026-11-20-harness-improvement.en.md), which still owns positioning, acceptance for the three layers, and platform limits. The [basic checks proposal](../product/2026-12-09-workspace-harness-checks.en.md) owns initial rule coverage. Move the existing trial and write flow to TypeScript first and remove the Rust sources, build, distribution, and protocol bridge. Then integrate trials, load observations, and verification with the shared change path.

## Alternatives considered

A trial-centered design reuses its current state and write flow but makes checks and Skill generation depend on a trial lifecycle they do not need. Separate write flows can ship independently but give version conflicts, review, and undo multiple owners. The shared change path centralizes those constraints. Each use case keeps its own execution and acceptance state. A local modular monolith allows verification of all three use cases through one installed entry.

## Acceptance criteria

- Deliver an end-to-end slice with Codex and a synthetic release project. Use `workflow.entry` to locate a broken script reference, then use the shared path to review, apply, recheck the same subject, and undo. Cover a target changed after review and an interrupted write.
- Create or update a release Skill from a selected successful task. Verify discovery, triggering, and the deliverable in a new session. Review and write the candidate through the same change path.
- Run a baseline and candidate for missed installation verification. Compare evidence of installation verification and normal packaging. A later Skill update or trial plan cites the lesson and shows which candidate or check it changed.
- Verify that each use case completes independently through the assembled structured CLI and installed plugin. Use a new trial to verify state reads, application, and undo. The product proposals own full rule and host acceptance.
- Invoke a use case from an entry different from the execution host. Verify that the entry does not change the selected configuration or execution host. Use the same release case to qualify read-only checks, Skill observation, and isolated execution for Claude Code. Simulate a CLI-only entry and verify that it can use a qualified execution host and gets a reason when it requests an unqualified capability.
- Verify the current contract through the structured entry. Verify that `check` directly returns a report summary and that change actions use proposal revisions and receipts. Send equivalent requests from different entries and verify consistent host selection and results.

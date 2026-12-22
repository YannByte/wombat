# Decision record: Resolve Harness assets by Agent and manage changes as complete revisions

[中文](2026-12-13-harness-assets.md) | English

Status: proposed

## Problem

A monthly report Skill calls a script to check totals. Project instructions say when to use the Skill. A Hook calls the same script before delivery. Testing only the new `SKILL.md` can miss changes to triggers or scripts. A file list alone cannot establish whether user rules apply, the script can run, or the report has correct totals.

One instruction file can contain procedures, constraints, and tool guidance. An extension can provide a Skill at runtime without a local file. How can checks, proposals, evaluation, and writes refer to the same assets while showing what the Agent actually used?

## Proposal

Keep the responsibilities of the [core plugins](2026-12-13-core-plugins.en.md). Separate asset definitions, Agent resolution, and runtime evidence. This design draws on complete revisions in Harness² and resource loading in Pi. See the [decision references](../../REFERENCES.md) for the implementations.

### Three domain objects

| Object | Question | What Workspace manages |
|---|---|---|
| Harness | What environment does the Agent work in? | The assets for a workspace, Agent, and selected configuration layers. Keep applicability conditions, reasons for resolving name conflicts, and gaps in discovery. |
| HarnessAsset | What influences the Agent's behavior? | An identifiable asset with an ID, type, name, source, and scope. It can have activation conditions, files, and relationships to other assets. |
| Revision | What will change? | A fixed set of edits, parent versions, diff, resulting tree fingerprint, dependency conditions, and improvement hypothesis. Refer to it by `changeId` and `revision` together. |

Asset identity must distinguish items with the same name from different providers. Sources include projects, users, managed settings, built-in capabilities, extensions, and runtime registrations. Locate files by source root and relative path. For assets without files, use the provider and native product ID. Record a verifiable version or fingerprint. Without a stable ID, retain only the current observation. A matching name alone cannot justify reuse of earlier evidence.

The Agent plugin supplies versioned `HarnessSurface` rules for layout, naming, format, precedence, triggers, content limits, validation, and installation. A `Tree` stores files by source root and normalized relative path. Each entry records a fingerprint and the permitted content or a snapshot reference. Unchanged files can reuse snapshots. Verify external capabilities against dependency conditions. Keep credentials out of the tree.

### Eight asset types and four behavioral responsibilities

| Asset type | Identification rules |
|---|---|
| Instruction | System prompts, project instructions, and prompt templates. A single instruction can include guardrails and tool guidance. |
| Memory | Persistent knowledge for the executing Agent. Manage lessons for the proposer separately. Turning a lesson into an instruction still requires a revision. |
| Skill | A reusable procedure and its resources. A report template can belong to a Skill. This month's ledger is a task input or fixture. |
| Tool | A capability that the Agent can call independently through the Agent, an extension, or MCP. Keep a script with its owner unless it is exposed as a separate tool. |
| Agent definition (Agent) | A reusable role, delegation conditions, and execution context. A subagent invocation belongs to the run record. |
| Hook | An action the Agent runs for a specified event and matching conditions. |
| Extension | A package that provides capabilities to the Agent under evaluation. Runtime manages Wombat's internal Cordis plugins. |
| Configuration | Permissions, trust, loading rules, and service settings. An instruction to check totals grants no permission to run a script. |

Classify each independently identifiable asset. Then analyze how it affects **context construction, tool interfaces, orchestration, and runtime control**. One asset can serve several purposes. For example, an extension can provide tools and change the prompt before execution. These responsibilities need no separate component records.

### Execution Harness and Improvement Harness

The Execution Harness determines how an Agent performs a task. The Improvement Harness determines how the improvement role proposes and tests changes. Both can reference the same asset version for different purposes. The executing Agent loads only the assets specified in the plan.

[Improvement](2026-12-14-improvement-contract.en.md) freezes an Improvement Harness snapshot at the start of an exploration. Fix the method and select roles, capabilities and experience as needed. These four groups reuse existing asset types and version references.

| Purpose | What the snapshot fixes | Source |
|---|---|---|
| Method | Improver plugin ID, behavior revision and effective settings, such as the Harness² strategy and step count | Runtime Binding and configuration fingerprint |
| Role | Required roles, role templates, domain prompts, visibility, Agent and model selections or the current conversation as source | Built-in Improver assets, Agent definitions and session bindings |
| Capability | Available Skills, tools and dependencies, such as a workbook verification script or read-only trace access | Asset references resolved by Workspace and authorized capability bindings |
| Experience | Confirmed practices, conditions and counterexamples, with reusable historical revisions or components | Lesson versions, revision references, component locations and fingerprints |

Workspace holds workspace assets and lessons. Runtime resolves bindings. Improvement stores references and fingerprints in Exploration. Source plugins retain original traces and deliverables. A reference grants no permissions. Verify original versions and dependencies on resume. Never substitute the latest version. Check current task facts and paths before reusing a component. Register a new revision to include it in the target.

**The [Harness² plugin](2026-12-13-harness-improvement-loop.en.md) includes the role templates and domain prompts.** Both interfaces use the same plugin revision. Workspace does not manage these prompts. Callers can only select a built-in domain and an applicable category. Workspace files, external parameters and benchmark adapters cannot supply or override prompt text. Tasks, user goals and lessons retain their own access limits.

**Freeze the selection.** Harness² resolves built-in identifiers and computes a fingerprint from the role templates, domain base and category guidance in use. Improvement records the method version, effective identifiers and fingerprint in the existing snapshot. It need not interpret domain fields or keep an editable copy of the prompts. Changes to unused domains leave this prompt fingerprint unchanged.

Use the same snapshot for every step, retry, resume and authorized reflection in an exploration. On resume, verify permissions and bindings. Assemble the prompts from the original identifiers and check the fingerprint. If the original version is unavailable, a fingerprint differs or access expires, stop the affected operation. Preserve history and report the gap. Never substitute defaults or a newer version. Start a new exploration to change versions.

**Keep snapshots and checkpoints separate.** The snapshot identifies the method and materials for the run. Candidate sets, step numbers, branch progress and pending predictions are run state. Improvement saves the method state needed for recovery in the Exploration checkpoint and references history by attempt ID. A new exploration selects authorized reusable assets and starts with fresh progress.

Only confirmed lessons and linked components can transfer automatically across tasks. New lessons cannot enter the current exploration. A method must propose and verify changes to role prompts, Skills or method settings separately. Methods cannot rewrite plugin code, authorization boundaries or evaluation rules.

### Applicability and activation

An asset specifies the target Agents, workspaces, directories, or subagents where it applies. Activation conditions identify the caller and timing. A user, model, or Agent can activate an asset. An asset can stay active, load on demand, require an explicit call, respond to an event, or depend on a condition. The Agent plugin interprets the conditions and execution context. For a Skill restricted to user invocation, test the explicit entry point. A positive test for automatic model activation is inapplicable. Still check for false activation.

### Four operational scopes

| Scope | How to determine it | Monthly report example |
|---|---|---|
| Discovery scope | Workspace searches permitted file locations and providers and records whether discovery completed. | A project and an extension each supply a report Skill with the same name. |
| Effective scope | Workspace resolves expected availability from configuration layers, directory, subagent, trust, and the target Agent’s precedence rules. | Explain which Skill wins and which instructions apply only when the Agent accesses the finance directory. |
| Edit scope | Workspace intersects Agent edit support, targets for this round, and authorization. This can include permitted new paths. | A proposal can change the project Skill. User instructions remain read-only. |
| Evaluation scope | Evaluation freezes the versions to install on each side, read-only dependencies, task inputs, and execution conditions. | Both sides use the same ledger and permissions. Only the candidate receives the proposed changes. |

`workspace` selects only the project layer. `workspace+user` also includes explicitly selected user material. Inclusion grants no additional edit rights. A new entry point can be absent from the baseline. Capabilities without files are read-only by default. To change their activation, review the proposed edit to an authorized source configuration.

Evaluation fixes the native Agent rules, provider versions, and required capabilities for both sides. It records discovery, availability, loading, activation, execution, and task outcomes separately. Loading by directory or on demand can be part of task behavior. If an external tool list changes a required capability outside the plan, stop the affected comparison and verify the conditions again. Stop the trial if instructions outside scope enter the isolated copy or if isolation cannot be verified.

When discovery is incomplete, a missing entry remains unconfirmed. Record which portion of a truncated instruction loaded. Record the reason when a trust policy disables a Hook. Link each observation to its execution, revision, and context at that time. Keep asset definitions unchanged.

### Relationships and impact analysis

Workspace derives relationships on demand from the file tree, provider declarations, and native Agent rules. It retains the source, conditions, and basis for each relationship. Identical inputs, rule versions, and resolution conditions must reproduce the same static relationships. Evaluation records capabilities added or withdrawn at runtime for each execution.

| Relationship | Direction | Use in checks |
|---|---|---|
| `contains` | Skill → bundled template or script | Check ownership and installation completeness. |
| `provides` | Extension → Skill or tool | Find capabilities affected by a provider upgrade or deactivation. |
| `references` | Instruction → Skill | Find broken paths or names. Mentioning a name proves only a reference. |
| `requires` | Skill → validation script or tool | Check required files, tool versions, and execution permissions. |
| `triggers` | Hook → validation script | Check events, matching conditions, and action entry points. |
| `overrides` | Higher priority item → displaced item | Explain which item loses precedence under the current conditions. A merge retains contributions from both. |

When a provider changes, follow `provides` to find affected capabilities. Trace consumers of the changes and affected capabilities, then check the dependencies of each entry point. Deduplicate by source, relationship type, target, and conditions. Stop repeated traversal at a cycle and report its path. Report a missing optional reference as a finding. If a required dependency is missing, unverifiable, or outside scope, block the affected trial and keep the draft for review. An unresolved dynamic reference remains unknown. It cannot justify deletion or broader permissions.

### Improve one revision at a time

Workspace exposes authorized assets, origins, versions, scope, dependencies and affected paths through read operations. Distinguish declarations, potential applicability and actual load evidence. Read authorized tasks by source. Save host-designed cases, suites and lessons through their asset operations. Bind lesson confirmation to an exact version.

[A direct host draft](2026-12-22-host-native.en.md) can stay in the conversation. For registration, `change.propose` accepts the project, goal, supported target paths, expected original digests or absence conditions and candidate content. Workspace checks authorization, starting state and dependencies and returns change and revision references. Registration leaves target files untouched. Review or evaluate an existing revision directly without exploration or a new proposal.

1. **Propose.** Improvement proposes edits in an isolated copy and specifies the task, target behavior, and behavior to preserve. Workspace checks the entire diff and its dependencies. Unchanged content comes from the parent. Include automatic trigger edits in the review. Omission does not authorize deletion.
2. **Execute and evaluate.** Evaluation installs each complete version in the native Agent layout. When a revision changes instructions, a Skill, a script, and a Hook together, the comparison applies to the set. Attribution to one edit requires a separate controlled comparison. Selection advances only the current version in the improvement loop.
3. **Apply and undo.** The diff from a parent to a revision explains that round's change. Workspace computes the cumulative diff from the original snapshot to the complete revision for user review and approval. Include inherited and merged edits even when the parents were never applied. Before the first write, check all targets, expected absent paths, and dependency versions. Stop the entire operation on conflict. Record progress and the states before and after each write. Verify the approved targets against the revision's result fingerprints after writing. After interruption, resume only verifiable operations. Undo checks all actual writes against the original receipt and preserves subsequent edits. Report partial completion explicitly.

This decision details the multi-file design reserved by the [revision framework](2026-12-11-harness-rsi-framework-design.en.md) and [Skill candidates](2026-12-12-skill-candidate-and-trigger-evaluation.en.md). The first single-file slice retains its original acceptance boundary. Script execution, writes to the real workspace, and permission changes require separate authorization.

## Alternatives considered

- **Identify assets by file or responsibility.** A file inventory misses dynamic capabilities. Splitting by responsibility requires tracking multiple sections of a single file. Independent entry points support both Skills with multiple files and tools without files.
- **Maintain a separate asset graph.** Queries are simple, but external file edits require synchronization between two sources. Rebuilding relationships by version requires retaining resolution conditions and repeating resolution when rules change.

## Acceptance criteria

1. Represent the same responsibilities in two Agent layouts. Cover one file with multiple responsibilities and a Skill with multiple files. Repeated resolution gives identical results for identical inputs. Changes after a rule version switch are explainable. Checks work without an executor.
2. Vary the working directory and both layer selections. Verify duplicate names, merges, overrides, and read-only sources. New targets are reviewable. Reject edits outside scope. Unexpected instructions from outside scope block the trial.
3. Exercise all six relationships with an extension, a report Skill, a Hook, and a shared script. Disabling the extension identifies the Skill that needs its tool. Changing the script identifies both callers. Test missing dependencies, cycles, dynamic references, and insufficient permissions. Static checks run no scripts.
4. Test a Skill without files, incomplete discovery, user-only invocation, directory triggers, partial instruction loading, and trust restrictions. Simulate external tool drift. Exclude affected results from selection.
5. Use a monthly report to distinguish a reference without loading, loading without activation, and successful script execution with an incorrect total. An improvement for the set alone cannot establish the effect of one edit.
6. Simulate dependency drift, an occupied new path, interrupted writes, and user edits after application. Verify that a conflict detected during preflight prevents all writes. Partial progress is verifiable. Recovery avoids duplicate writes. Undo preserves subsequent edits.
7. Change instructions in the first round. Inherit that version and edit a Skill in the next round. Leave parents unapplied. Test both successive revisions and a merge with multiple parents. Verify that review and application match the complete evaluated content and that undo covers both actual writes.
8. With no prompt files, start explorations with the default domain, an explicit domain and a domain with a category. Verify the same selection on retry and resume. Check fingerprint stability after changes to an unused domain. Change selected content, remove the original version or revoke access. Verify that affected operations stop and history remains available.
9. Register a host draft without Improvement and review that exact revision. Verify unchanged project files. Reject registration after source edits or creation of a file expected to be absent.

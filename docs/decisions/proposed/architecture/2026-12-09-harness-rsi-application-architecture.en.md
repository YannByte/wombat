# Decision Note: Workspace Harness RSI application architecture

[中文](2026-12-09-harness-rsi-application-architecture.md) | English

Status: proposed

## Problem

Wombat needs to turn workspace problems and task experience into changes that users can review, verify, and undo. Coupling candidate content, execution stages, and acceptance verdicts inside a single trial record prevents candidates from Check, Skill generation, or user edits from sharing uniform review and write semantics. The architecture decouples candidate revisions from evaluation runs so candidates from any source can enter evaluation independently and complete review and application under the same revision.

## Proposal

Wombat runs locally as a modular monolith using TypeScript and Node.js. The host calls the CLI through one main Skill. The CLI calls typed operations in process. Hosts run model sessions in bounded subprocesses. Records and deliverables stay local. No daemon is required.

By default, the user invokes Wombat through a plugin or Skill in their current host to improve the effective Harness acting on the current workspace. Because real hosts load instructions, Skills, Hooks, and settings in layered precedence order (system/organization policy → machine user space → workspace root → current subdirectory), the workspace, working directory, and target host define the request scope: checks and diagnostics incorporate user-space layers that affect the workspace as read-only evidence, while default writes stay strictly scoped to workspace files without automatically mutating user-space or system settings. The user can select evidence from the current task or historical sessions, then decide whether to apply an accepted change to the current workspace.

### Shared boundaries

1. **Create a candidate before evaluation.** A candidate describes a specific, reviewable workspace change identified by `changeId` and `revision`. Workspace registers a candidate from an inspection recommendation, an Agent proposal, or a user edit. Evaluation, review, and application each reference that revision. Iterating on one candidate creates a new revision while existing evidence stays with the original revision; combining distinct candidates creates a new change that cites its parent revisions without overwriting the originals.
2. **Match evidence to the claim.** Rules judge configuration and references. Host observations establish actual loading, triggering, or execution. To compare task behavior, use baseline and candidate deliverables under fixed conditions. Orchestration selects evidence for the claim and reports gaps.
3. **Apply changes in a separate operation.** Candidate editing and task execution run in isolated or controlled environments. After the user confirms the specific revision, the shared write entry checks target and dependency versions, writes to the workspace, and returns an undo receipt. Lessons extracted by reflection must reference their source evidence and check applicability before reuse.

### Two levels of improvement

Draw on Harness² for within-task comparisons and cross-task lesson feedback. The execution Harness consists of the instructions, Skills, scripts, tools, and settings that tasks in the current project actually use. The improvement Harness comprises the Wombat Skill, TypeScript orchestration, and lesson records, scheduling rule checks, candidate generation, trials, and review according to the user's goal. Inspection, improvement, and evaluation can start independently. See the [references](../../REFERENCES.md) for the upstream method and implementation.

Use the [improvement loop](2026-12-13-harness-improvement-loop.en.md) for proposal, execution, and evaluation. Composition is optional in a later round. Compare a single existing candidate directly with the baseline. With multiple candidates, use trial results to select or combine changes. Verify a composition when it produces a different revision. Across tasks, retain applicability, reasons for acceptance or rejection, and evidence for later proposals and checks. Keep lesson references and acceptance conditions fixed during a comparison, then update lesson records after it completes.

### Module boundaries

The [core plugin decision](2026-12-13-core-plugins.en.md) supersedes the original mapping to four delivery directories. See [Wombat architecture](../../../development/architecture.en.md) for ownership and allowed dependencies. Consumers define ports. Only composition connects concrete host and strategy implementations.

### Agent responsibilities and invocation

The [improvement loop](2026-12-13-harness-improvement-loop.en.md) schedules proposal, execution, and evaluation. The table gives the responsibilities within these nodes and during subsequent reflection. One host can perform multiple roles. TypeScript executes deterministic rules, command-event and structured-artifact checks, freezes criteria, and applies confirmed changes, so configuration checks and rechecks require no model calls. The current session can submit structured proposals, compositions, and reflections, while task execution, semantic grading, and blind comparison each run in fresh isolated sessions.

| Role | Inputs and outputs |
|---|---|
| Proposer | Reads the user's goal, current Harness, relevant rule results, selected task evidence, and applicable lessons; returns candidate diffs with provenance, expected behavior, and behavior to preserve, or recommends keeping the current Harness. WikiSkill is one method for turning lessons into a Skill candidate. |
| Executor | Uses the fixed task, inputs, and Harness for the run; completes the task in an independent session and produces execution events and deliverables. The baseline and candidates use the same host, model, and permissions. |
| Grader | Invoked only when a frozen criterion requires semantic or content judgment; reads task requirements, grading instructions, artifacts, and authorized trace excerpts for a single trial, returning itemized verdict suggestions with evidence locations. |
| Comparator | Invoked only when the plan specifies an open-ended quality comparison; compares neutrally labeled artifacts with identities and prior verdicts isolated, returning per-dimension quality preferences to supplement comparison verdicts. |
| Composer | Reads diffs, execution records, deliverables, comparison verdicts (and unblinded blind-review results when used) across multiple candidates, recommending whether to keep the baseline, select a candidate, or combine changes with supporting evidence. |
| Reflector | Reads verification results, human corrections, and adoption or rejection reasons; separates observed facts from testable hypotheses, extracts lessons with applicability, evidence, and counterexamples, and distinguishes user conventions from observed runs. |

### Host capabilities and binding

Each host provides capabilities as an internal plugin. See [Cordis and host plugin composition](2026-12-13-cordis-host-plugins.en.md) for registration, dependency injection, and lifecycle management. The table defines the capabilities operations require.

A plugin or Skill defaults to its current host as the target. Standalone CLI calls can specify an explicit host or fall back to the project default. After resolving the target, orchestration selects adapters for the capabilities the use case requires and records the host, version, and working directory in the plan. Multi-host support lets each host connect to the same workspace improvement flow through its own adapters.

| Integration capability | Boundary |
|---|---|
| Static interpretation | A file adapter recognizes project instructions, Skills, hooks, and workflow entries for a configuration format. It returns facts with provenance from workspace files. |
| Role suggestions and reviews | A session adapter takes the role task, authorized materials, edit scope, and output contract from the application service and returns proposals, grading, blind comparison, composition, or suggested lessons for domain validation. |
| Load observation | An observation adapter collects evidence of actual discovery, loading, or triggering for the selected host and version. Bind the evidence to the session and file revision. |
| Isolated task execution | An execution adapter runs the fixed task, returns execution events and deliverables, and handles cancellation and cleanup. A comparison fixes the host, version, model, configuration, and permissions. |

Qualify host capabilities separately by version and platform. Report static checks separately for each selected configuration format. If the current target cannot execute, report the missing capability and retain the candidate for verification. When the user explicitly selects another host for verification, create a plan and verdict for that target. Limit DSH Bundle checks to static inspection.

### Entry points and domain operations

Host conversations and automation share the [public operation contract](2026-12-13-host-operations.en.md). The table describes business responsibilities. Generate names and parameters from plugin declarations. Interfaces keep no separate action list.

| Task | Input and result |
|---|---|
| Checks and evidence | Check a workspace or candidate revision, retrieve evidence from a check record, and recheck the original subject. |
| Candidate creation | Read the goal, scope, and evidence selected by the user. Return a candidate revision or a reason to keep the current state. Workspace can register a revision based on an inspection recommendation. |
| Triggering, comparison, and exploration | Verify Skill discovery and activation, create a frozen plan, start, resume, or rerun comparisons, and run budgeted multi-round exploration. The detailed framework defines trial specifications, run identities, and retry behavior. |
| Review and application | Review an exact revision and its evidence. Reselect or apply after confirmation, and undo or recheck disk state by a receipt issued by this system. The detailed framework defines identity checks for reselection and application approval. |
| Reflection and lessons | Perform edit-level attribution and reflection, and propose, confirm, query, suspend, and holdout-verify reusable lesson revisions. |
| Case assets and regression suites | Maintain lightweight regression Cases and micro-fixtures in the dedicated Wombat workspace and run cross-model upgrade and Harness pruning comparisons. See [evaluation Case technical design](2026-12-12-evaluation-cases-design.en.md). |
| Review report | Generate a [local static review report](2026-12-12-local-review-report.en.md) from committed workspace records. |

An inspection returns a result reference and summary. See the [inspection output decision](2026-12-10-check-output-contract.en.md) for the complete record and on-demand evidence. A configuration repair can go through check, review, application, and recheck. Create an evaluation plan when a candidate needs runtime verification or behavior comparison. Clients discover available actions and result contracts through the structured API.

### Detailed design

The [improvement loop](2026-12-13-harness-improvement-loop.en.md) defines scheduling and selection. The decision on [host plugins](2026-12-13-cordis-host-plugins.en.md) covers service binding and lifetimes. The [detailed framework design](2026-12-11-harness-rsi-framework-design.en.md) owns the core domain model, candidate writes and rollback, evaluation state machine, multi-host ports, and delivery order for the kernel and subsequent slices; [Skill candidate structure and trigger verification](2026-12-12-skill-candidate-and-trigger-evaluation.en.md) owns Skill baselines, artifact-feedback iteration, and trigger-description verification; [multi-role orchestration, review isolation, and lesson feedback](2026-12-12-harness-rsi-orchestration-and-reflection.en.md) owns role contracts, context isolation, reselection, and lesson feedback; [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md) defines project lookup and path isolation. The [Storage decision](2026-12-13-workspace-storage.en.md) defines the roles of asset files, snapshots, and the project database. The [evaluation Case technical design](2026-12-12-evaluation-cases-design.en.md) owns reusable Case assets, drift detection, and cross-model or pruning regression suites. The [local static review report](2026-12-12-local-review-report.en.md) owns offline single-file HTML report generation, visual contracts, and security bounds.

## Alternatives considered

Separate write flows could ship independently, but would split ownership of version conflicts, review, and undo. The shared change path centralizes those constraints while keeping each use case's execution and acceptance state separate. Retaining a local modular monolith lets all three use cases be verified through one installed entry.

## Acceptance criteria

- Verify that each use case completes independently through the assembled structured CLI and installed plugin. Use a new trial to verify state reads, application, and undo. The product proposals own full rule and host acceptance.
- Invoke the default use case from an installed plugin or Skill. Verify that it targets the current workspace and its host. Verify static checks for Codex, Claude Code, and DSH. Verify Skill activation and isolated execution only on Codex. Trial requests for the other hosts must retain the candidate and report the capability gap.
- Specify a verification host from the standalone CLI and verify that the plan binds that target.
- Verify the current contract through the structured entry. Verify that inspection returns a result reference and summary and that change actions use proposal revisions and receipts. Send equivalent requests from different entries and verify consistent host selection and results.

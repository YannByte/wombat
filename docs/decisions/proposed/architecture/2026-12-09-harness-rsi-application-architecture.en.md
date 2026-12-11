# Decision Note: Workspace Harness RSI application architecture

[中文](2026-12-09-harness-rsi-application-architecture.md) | English

Status: proposed

## Problem

Wombat needs to turn workspace problems and task experience into changes that users can review, verify, and undo. Workspace checks and Codex trials already produce changes with evidence. The current trial record binds candidate content to fixed execution stages and acceptance results. A candidate from Skill generation or an external edit needs to enter evaluation independently and use the same revision for review and application.

## Proposal

Wombat uses TypeScript and Node.js for a local modular monolith with one Codex plugin and one CLI. Rules, state, and application orchestration communicate through typed in-process interfaces. The selected host runs model sessions. The CLI bounds the scope, duration, and output of host subprocesses. Keep workspace records and task artifacts local. The first release requires no daemon.

By default, the user invokes Wombat through a plugin or Skill in their current host to improve the Harness that host uses in the current workspace. The workspace, working directory, and target host define the request scope. The user can select evidence from the current task or historical sessions, then decide whether to apply an accepted change to the current workspace.

### Shared boundaries

1. **Create a candidate before evaluation.** A candidate describes a specific, reviewable workspace change. Use `changeId` and `revision` to identify its content. Check, the Proposer, or a user-supplied edit can produce a candidate. Evaluation, review, and application each reference that revision. Editing the candidate creates a new revision. Existing evidence stays with the original revision.
2. **Match evidence to the claim.** Rules judge configuration and references. Host observations establish actual loading, triggering, or execution. To compare task behavior, use baseline and candidate deliverables under fixed conditions. Orchestration selects evidence for the claim and reports gaps.
3. **Apply changes in a separate operation.** Candidate editing and task execution run in isolated or controlled environments. After the user confirms the specific revision, the shared write entry checks target and dependency versions, writes to the workspace, and returns an undo receipt. Lessons extracted by reflection must reference their source evidence and check applicability before reuse.

### Two levels of improvement

Draw on Harness² for within-task comparisons and cross-task lesson feedback. The execution Harness consists of the instructions, Skills, scripts, tools, and settings that tasks in the current project actually use. The improvement Harness comprises the Wombat Skill, TypeScript orchestration, and lesson records, scheduling rule checks, candidate generation, trials, and review according to the user's goal. Check, Learn, and Improve can start independently. See the [references](../../REFERENCES.md) for the upstream method and implementation.

Within a task, follow Propose–Probe–Compose. Compare a single existing candidate directly with the baseline. With multiple candidates, use trial results to select or combine changes. Verify a composition when it produces a different revision. Across tasks, retain applicability, reasons for acceptance or rejection, and evidence for later proposals and checks. Keep lesson references and acceptance conditions fixed during a comparison, then update lesson records after it completes.

### Module boundaries

| Module | Location and responsibility |
|---|---|
| Plugin and CLI | `plugin/` provides one main Skill, routes user intent to the three use cases, and presents review results. `cli/` owns structured access, protocol discovery, rendering, and exit status. |
| Application orchestration | `client/src/node/` receives requests from each entry point and calls rules and agents according to the problem and the evidence needed. It owns call order, cancellation, budget, and process lifetime. |
| Host adapters and task execution | TypeScript owns file discovery, host capability detection, configuration and session observations, and isolated execution. Declare read-only discovery, load observation, and isolated execution as separate capabilities. Report missing capabilities or evidence for unqualified versions or platforms. |
| Rules and evaluation | Check uses a shared set of on-demand TypeScript rules. Orchestration supplies the scope and subject. Rules return facts with provenance, findings, or an optional repair. Follow the [rule catalog domain model](2026-12-09-harness-rule-catalog.en.md). TypeScript checks execution events and deliverables against conditions fixed before the trial. |
| Changes and local state | TypeScript owns proposal revisions, workspace writes and undo, persistence, and recovery. The three use cases write to the real workspace through the same module. |
| Evidence and lessons | TypeScript collects evidence, manages record versions and references, and extracts lessons through the host. Later use cases select lessons by workspace and task conditions and record which candidate, verdict, or check each lesson influenced. |

### Agent responsibilities and invocation

The four Agent roles are responsibilities in the improvement flow. The same host can perform multiple roles as needed. The current session can provide task material or submit a structured suggestion. Behavior verification uses fresh isolated sessions. TypeScript runs rules, fixes the acceptance conditions, checks evidence, records state, and applies changes after user confirmation. Rules alone can complete a configuration check and recheck.

| Role | Inputs and outputs |
|---|---|
| Proposer | Reads the user's goal, current Harness, relevant rule results, selected task evidence, and applicable lessons. Returns candidate diffs with provenance, expected behavior, and behavior to preserve. It can recommend keeping the current Harness. WikiSkill is one method for turning lessons into a Skill candidate. |
| Executor | Uses the fixed task, inputs, and Harness for the run. Completes the task in an independent session and produces execution events and deliverables. The baseline and candidates use the same host, model, and permissions. |
| Composer | For multiple candidates, reads diffs, execution records, deliverables, and check results. Recommends keeping the baseline, selecting a candidate, or combining changes, with evidence for its choice. |
| Reflector | Reads verification results, human corrections, and reasons for acceptance or rejection. Extracts a lesson with applicability, evidence, and counterexamples. Identifies whether the lesson is based on an explicit user requirement or on observed behavior. |

### Host capabilities and binding

A plugin or Skill defaults to its current host as the target. Standalone CLI calls can specify an explicit host or fall back to the project default. After resolving the target, orchestration selects adapters for the capabilities the use case requires and records the host, version, and working directory in the plan. Multi-host support lets each host connect to the same workspace improvement flow through its own adapters.

| Integration capability | Boundary |
|---|---|
| Static interpretation | A file adapter recognizes project instructions, Skills, hooks, and workflow entries for a configuration format. It returns facts with provenance from workspace files. |
| Candidate editing | An editing adapter takes selected material and an editable scope and returns structured suggestions or a candidate diff. |
| Load observation | An observation adapter collects evidence of actual discovery, loading, or triggering for the selected host and version. Bind the evidence to the session and file revision. |
| Isolated task execution | An execution adapter runs the fixed task, returns execution events and deliverables, and handles cancellation and cleanup. A comparison fixes the host, version, model, configuration, and permissions. |

Qualify host capabilities separately by version and platform. Report static checks separately for each selected configuration format. If the current target cannot execute, report the missing capability and retain the candidate for verification. When the user explicitly selects another host for verification, create a plan and verdict for that target. Qualify DSH Bundle checks and DSH runtime verification with their respective evidence.

### Entry points and domain operations

Check, Learn, and Improve express user intent. Conversation and automation map those intents to the same domain operations. The existing `wombat system call --json` and `harness` method carry structured requests. The table defines the proposed operations and their responsibilities.

| Operation | Proposed actions | Input and result |
|---|---|---|
| Checks and evidence | `check`, `check_findings`, `recheck` | Check a workspace or candidate revision, retrieve evidence from a check record, and recheck the original subject. |
| Candidate creation | `propose` | Read the goal, scope, and evidence selected by the user. Return a candidate revision or a reason to keep the current state. Static rules can produce the same kind of candidate. |
| Verification and comparison | `evaluation_plan`, `evaluation_run`, `evaluation_status` | Bind the baseline, candidates, or both according to the use case, and fix the goal, conditions, and budget. Baseline observation, single-candidate verification, and comparison share the evidence record model. Results can be retrieved after execution. |
| Review and application | `change_review`, `change_apply`, `change_undo` | Review a specific revision and its evidence, apply after confirmation, or undo by receipt. |

`check` returns a report summary in one call. See the [Check output decision](2026-12-10-check-output-contract.en.md) for the complete record and on-demand evidence. A configuration repair can go through check, review, application, and recheck. Create an evaluation plan when a candidate needs runtime verification or behavior comparison. Clients discover available actions and result contracts through the structured API.

### Detailed design

The [detailed framework design](2026-12-11-harness-rsi-framework-design.en.md) defines handoffs for candidate revisions, evidence, evaluation runs, workspace writes, and lesson feedback. It also defines the first end-to-end delivery scope.

## Alternatives considered

Separate write flows could ship independently, but would split ownership of version conflicts, review, and undo. The shared change path centralizes those constraints while keeping each use case's execution and acceptance state separate. Retaining a local modular monolith lets all three use cases be verified through one installed entry.

## Acceptance criteria

- Verify that each use case completes independently through the assembled structured CLI and installed plugin. Use a new trial to verify state reads, application, and undo. The product proposals own full rule and host acceptance.
- Invoke the default use case from an installed plugin or Skill. Verify that it targets the current workspace and its host. Use the same release case to qualify read-only checks, Skill observation, and isolated execution separately for Codex and Claude Code. Simulate missing execution capability on the current host. Verify that the reason is available and the candidate is retained.
- Specify a verification host from the standalone CLI and verify that the plan binds that target.
- Verify the current contract through the structured entry. Verify that `check` directly returns a report summary and that change actions use proposal revisions and receipts. Send equivalent requests from different entries and verify consistent host selection and results.

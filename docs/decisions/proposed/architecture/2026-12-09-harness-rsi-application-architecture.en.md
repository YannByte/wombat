# Decision Note: Workspace Harness RSI application architecture

[中文](2026-12-09-harness-rsi-application-architecture.md) | English

Status: proposed

## Problem

Wombat needs to turn workspace problems and task experience into changes that users can review, verify, and undo. Workspace checks and Codex trials already produce changes with evidence. The current trial record binds candidate content to fixed execution stages and acceptance results. A candidate from Skill generation or an external edit needs to enter evaluation independently and use the same revision for review and application.

## Proposal

Wombat uses TypeScript and Node.js for a local modular monolith with one Codex plugin and one CLI. Rules, state, and application orchestration communicate through typed in-process interfaces. The selected host runs model sessions. The CLI bounds the scope, duration, and output of host subprocesses. Keep workspace records and task artifacts local. The first release requires no daemon.

### Shared boundaries

1. **Create a candidate before evaluation.** A candidate describes a specific, reviewable workspace change. Use `changeId` and `revision` to identify its content. Check, the Proposer, or a user-supplied edit can produce a candidate. Evaluation, review, and application each reference that revision. Editing the candidate creates a new revision. Existing evidence stays with the original revision.
2. **Match evidence to the claim.** Rules judge configuration and references. Host observations establish actual loading, triggering, or execution. To compare task behavior, use baseline and candidate deliverables under fixed conditions. Orchestration selects evidence for the claim and reports gaps.
3. **Apply changes in a separate operation.** Candidate editing and task execution take place in controlled work environments. After the user confirms the specific revision, the shared write entry checks target and dependency versions, writes to the workspace, and returns an undo receipt. Lessons from reflection reference their source evidence. Check applicability when reusing them.

### Two levels of improvement

Use the two levels of recursion from Harness² to organize improvement. The execution Harness is the set of instructions, Skills, scripts, tools, and settings used for a task. The improvement Harness uses the user's goal and available evidence to arrange rule checks, candidate generation, trials, review, and lesson recording. Check, Learn, and Improve are independent product entry points. TypeScript orchestration selects the capabilities needed for the problem. See the [references](../../REFERENCES.md) for the upstream method and implementation.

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

The four agent roles can use the same model and are invoked as the task requires. TypeScript runs rules, fixes the acceptance conditions, checks evidence, records state, and applies changes after the user confirms them. Rules alone can complete a configuration check and recheck.

| Role | Inputs and outputs |
|---|---|
| Proposer | Reads the user's goal, current Harness, relevant rule results, selected task evidence, and applicable lessons. Returns candidate diffs with provenance, expected behavior, and behavior to preserve. It can recommend keeping the current Harness. WikiSkill is one method for turning lessons into a Skill candidate. |
| Executor | Uses the fixed task, inputs, and Harness for the run. Completes the task in an independent session and produces execution events and deliverables. The baseline and candidates use the same host, model, and permissions. |
| Composer | For multiple candidates, reads diffs, execution records, deliverables, and check results. Recommends keeping the baseline, selecting a candidate, or combining changes, with evidence for its choice. |
| Reflector | Reads verification results, human corrections, and reasons for acceptance or rejection. Extracts a lesson with applicability, evidence, and counterexamples. Identifies whether the lesson is based on an explicit user requirement or on observed behavior. |

### Host capabilities and binding

Select hosts based on the capabilities each operation needs. The workspace configuration format determines how to interpret files statically. Select adapters separately for proposal generation, load observation, and task execution. The caller can constrain host selection. Orchestration records the resolved host, version, and working directory in the plan. The plugin, conversation, or CLI provides user intent and inputs.

| Integration capability | Boundary |
|---|---|
| Static interpretation | A file adapter recognizes project instructions, Skills, hooks, and workflow entries for a configuration format. It returns facts with provenance from workspace files. |
| Candidate editing | An editing adapter takes selected material and an editable scope and returns structured suggestions or a candidate diff. |
| Load observation | An observation adapter collects evidence of actual discovery, loading, or triggering for the selected host and version. Bind the evidence to the session and file revision. |
| Isolated task execution | An execution adapter runs the fixed task, returns execution events and deliverables, and handles cancellation and cleanup. A comparison fixes the host, version, model, configuration, and permissions. |

Qualify host capabilities separately by version and platform. Report static checks separately for each selected configuration format. Collect and judge behavior evidence separately for each host on which a candidate runs. If the selected host cannot execute, report the missing capability. Using a different host requires a corresponding plan. Qualify DSH Bundle checks and DSH runtime verification with their respective evidence.

### Entry points and domain operations

Check, Learn, and Improve express user intent. Conversation and automation map those intents to the same domain operations. The existing `wombat system call --json` and `harness` method carry structured requests. The table defines the proposed operations and their responsibilities.

| Operation | Proposed actions | Input and result |
|---|---|---|
| Checks and evidence | `check`, `check_findings`, `recheck` | Check a workspace or candidate revision, retrieve evidence from a check record, and recheck the original subject. |
| Candidate creation | `propose` | Read the goal, scope, and evidence selected by the user. Return a candidate revision or a reason to keep the current state. Static rules can produce the same kind of candidate. |
| Verification and comparison | `evaluation_plan`, `evaluation_run`, `evaluation_status` | Bind candidates, verification goals, conditions, and budget to a plan. Single-candidate verification and baseline comparison share evidence records. Results can be retrieved after execution. |
| Review and application | `change_review`, `change_apply`, `change_undo` | Review a specific revision and its evidence, apply after confirmation, or undo by receipt. |

`check` returns a report summary in one call. See the [Check output decision](2026-12-10-check-output-contract.en.md) for the complete record and on-demand evidence. A configuration repair can go through check, review, application, and recheck. Create an evaluation plan when a candidate needs runtime verification or behavior comparison. Clients discover available actions and result contracts through the structured API.

### Interfaces and data ownership

Keep `wombat system call --json` and the `harness` method. Checks and rechecks, Skill candidate generation and verification, trial planning and execution, and change application and undo have distinct actions and result types. Generate types, JSON Schema, and validators from TypeScript contract definitions. The CLI distinguishes findings from execution failures. Only application orchestration calls internal state operations.

| Record | Contents and ownership |
|---|---|
| Workspace and snapshot | Workspace identity, working directory, host and version, and the relevant Harness files with fingerprints. Static checks record read scope. Tasks intended for replay fix the selected material and Harness version. |
| Check record | Scope, rule revisions, subject identities, evidence, and results. The complete record supports evidence queries, repairs, and rechecks. |
| Evaluation plan and result | Claim to verify, task material, independent checks, behavior to preserve, execution conditions, and candidate revision. A comparison also records the baseline and each run. Store large artifacts separately and attach bounded references. |
| Change proposal and receipt | Workspace, source, expected file version or absent target, diff, evidence references, and revision. A receipt records fingerprints before and after writing and the application or undo state. |
| Lesson | Applicability, effective practice, counterexamples, evidence references, and invalidation conditions. Record the reference in a later plan and the decision it changed. Distinguish retrieval from use. |

Keep persistent records under a versioned namespace in the existing local data directory. Version storage and the public protocol independently. The first slice supports single-file changes. A workspace lock coordinates Wombat processes. The trial state module uses bundled Node SQLite for a lock that releases on process exit. Business state and write intent use JSON. Verify the reviewed revision and target fingerprint, save write intent, replace the target, and commit state. After interruption, recover from the file fingerprint or report a conflict. Undo verifies the applied fingerprint and preserves later user edits.

### On-demand workflows and feedback

- **Run rules.** Check can inspect a workspace on its own. Orchestration can also inspect the current state before proposing a change, check a candidate before a trial, or recheck the original subject after application. Static checks read facts. Rules can generate a change for review when the repair is known.
- **Generate and verify a Skill.** The Proposer reads user-selected task material and a few applicable lessons. Orchestration checks the candidate's metadata and references. The Executor then verifies discovery, triggering, and an independent task deliverable in a fresh isolated session. Improve can compare the same candidate revision. Store active Skills separately from source evidence and lessons.
- **Compare and compose.** Fix the task, snapshot, host, model, permissions, independent checks, and budget. For a single candidate, run the baseline and candidate. Exploration can reuse the existing baseline, two candidates, and composed revision. Each run uses an independent copy. TypeScript checks improvements and regressions. The user reviews and applies a change through the shared entry.
- **Record lessons.** Call the Reflector when needed after verification. A later task case, Skill update, or trial plan records which candidate or acceptance condition a lesson changed. Rule suggestions ship after review and fixture acceptance.

### Migration boundary

On delivery, this decision supersedes the trial-specific write design in the [Harness improvement proposal](../product/2026-11-20-harness-improvement.en.md), which owns product positioning, use-case acceptance, and platform limits. The [basic checks proposal](../product/2026-12-09-workspace-harness-checks.en.md) owns rule coverage. Reuse the TypeScript check, trial, and write implementations. First take an existing or new `SKILL.md` candidate through static checks, host verification, review, application, and undo in one workspace. Then pass the same revision to baseline comparison and lesson feedback.

## Alternatives considered

A trial-centered design reuses its current state and write flow but makes checks and Skill generation depend on a trial lifecycle they do not need. Separate write flows can ship independently but give version conflicts, review, and undo multiple owners. The shared change path centralizes those constraints. Each use case keeps its own execution and acceptance state. A local modular monolith allows verification of all three use cases through one installed entry.

## Acceptance criteria

- Deliver an end-to-end slice with Codex and a synthetic release project. Use `workflow.entry` to locate a broken script reference, then use the shared path to review, apply, recheck the same subject, and undo. Cover a target changed after review and an interrupted write.
- Create or update a release Skill from a selected successful task. Verify discovery, triggering, and the deliverable in a new session. Review and write the candidate through the same change path.
- Run a baseline and candidate for missed installation verification. Compare evidence of installation verification and normal packaging. A later Skill update or trial plan cites the lesson and shows which candidate or check it changed.
- Verify that rules alone can repair and recheck a broken reference. Verify direct comparison of a single candidate and rerun a composition that produces a new revision. Link rule and trial evidence to the checked snapshot and candidate revision.
- Take the same change revision through evaluation, review, and application. After a new revision is issued, evidence remains with the old revision and an application request for that revision returns a conflict. For a new Skill, require the target to be absent before creation and restore that state on undo.
- Verify that each use case completes independently through the assembled structured CLI and installed plugin. Use a new trial to verify state reads, application, and undo. The product proposals own full rule and host acceptance.
- Invoke a use case from an entry different from the execution host. Verify that the entry does not change the selected configuration or execution host. Use the same release case to qualify read-only checks, Skill observation, and isolated execution for Claude Code. Simulate a CLI-only entry and verify that it can use a qualified execution host and gets a reason when it requests an unqualified capability.
- Verify the current contract through the structured entry. Verify that `check` directly returns a report summary and that change actions use proposal revisions and receipts. Send equivalent requests from different entries and verify consistent host selection and results.

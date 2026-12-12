# Decision note: Detailed Harness RSI framework design

[中文](2026-12-11-harness-rsi-framework-design.md) | English

Status: proposed

## Problem

The [workspace Harness RSI application architecture](2026-12-09-harness-rsi-application-architecture.en.md) defines the two levels of improvement, module boundaries, Agent responsibilities, and host selection. Checks, Skill creation, and behavior comparisons need shared change semantics and separate evidence and execution records. A finding or a lesson can lead to a candidate, which goes through verification and user review before a workspace write. Evidence from the run can inform later tasks.

## Proposal

### Two loops for execution and improvement

Harness² separates Propose–Probe–Compose within a task from reuse of lessons across tasks. For one task, Wombat runs the baseline and candidate on the same inputs and uses observed behavior to guide selection of a verified revision. After review, only lessons with evidence and applicability conditions inform the next improvement. Workspace instructions, Skills, and settings form the execution Harness. The Wombat Skill and application orchestration form the improvement Harness that selects materials, plans tests, and retrieves lessons. Both loops share the workspace identity, candidate revisions, and evidence references. See the [references](../../REFERENCES.md) for the research and upstream implementation.

```mermaid
flowchart LR
    User["Workspace task or user correction"] --> Intake["Skill and CLI"]
    Intake --> Check["Check: rules and evidence"]
    Intake --> Propose["Propose: a candidate revision"]
    Check -->|Repair available| Change["Change: reviewable revision"]
    Propose --> Change
    Change --> Eval["Evaluation: baseline and candidate"]
    Eval --> Review["User review"]
    Change -->|Rule evidence| Review
    Review -->|Eligible and approved| Apply["Apply, recheck, or undo"]
    Eval --> Reflect["Reflect on evidence"]
    Review --> Reflect
    Reflect --> Lesson["Scoped lesson revision"]
    Lesson --> Next["Next improvement task"]
    Next --> Intake
```

Each evaluation freezes the workspace snapshot, host and model, criteria, candidate revision, and lessons. Successive trials for the same task use a fixed set of lesson revisions. Observations made during the trial first inform that run's review. Later tasks read newly confirmed lessons. TypeScript validates structured candidate, composition, and reflection proposals. The user confirms the exact revision before any workspace write. Wombat rules, permissions, and the main Skill remain subject to the project's delivery process.

### Subdomains and bounded contexts

The core domain uses evidence to improve the current workspace's Harness. It contains three bounded contexts for changes, evaluation, and lessons. Workspace checks are a supporting subdomain and use the existing rule model. They can run independently and supply findings, verdicts, and suggested repairs to the core domain.

| Bounded context | Authority and public contract |
|---|---|
| Workspace checks | Own check scope, rules, findings, and recheck correspondence. Publish check records and suggested repairs under the [rule catalog domain model](2026-12-09-harness-rule-catalog.en.md). The application layer converts a selected repair suggestion into a change candidate. |
| Harness changes | Own candidate revisions, review, application, and undo. Expose the specified revision and its write preconditions to evaluation. Accept verification verdicts by revision reference and provide receipts for rechecks and post-application observations. |
| Task evaluation | Own task snapshots, plans, trials, and independent verdicts. Read the exact candidate revision and relevant evidence, freeze the conditions, and run through a host port. Publish verdicts and evidence references tied to the revision and run. |
| Lessons | Own lesson extraction, filtering, and references. Read user corrections, run results, and reasons for adoption or rejection. Provide applicable lessons and their sources to later proposals and evaluation plans. |

The application layer invokes each context according to the use case. Contexts exchange public commands, results, and stable references. Host adapters translate each host's layout, session events, and artifacts into domain facts or observations. Ports and adapters provide access to files, processes, clocks, and local storage. The contexts run as modules within one process.

### Aggregates and consistency boundaries

The first slice has three independently mutable aggregates. Checks use their existing read-only record model. Aggregate roots control state changes within their boundaries. Across aggregates, the application service coordinates operations using identities or versioned references.

| Aggregate root | Internal entities | Invariants |
|---|---|---|
| `Change`, identified by `changeId` | One or more `CandidateRevision` entities and zero or more `ChangeApplication` entities | Maintain one current revision within the workspace. Submitting a new revision requires matching the expected current revision. Application requires confirmation for the current revision and fulfillment of target and dependency preconditions. A change can have at most one active application record (writing, applied and not undone, or undergoing undo). Undo checks the current file against its application record and preserves later user edits. |
| `Evaluation`, identified by `evaluationId` | Zero or more `EvaluationRun` entities, each with zero or more `Trial` entities | Hold one immutable `EvaluationPlan`, with at most one active run per plan. Each trial uses the snapshot pinned in the plan and one specified baseline or candidate revision. Completion, interruption, and cancellation retain recorded evidence. Verdicts cite the specific trials that produced the evidence. |
| `Lesson`, identified by `lessonId` | One or more `LessonRevision` entities | Maintain the current revision. Each reusable revision has applicability conditions and evidence sources. Changing the practice or its applicability creates a new revision. Plans pin the revision they use, and later revisions preserve traceability to earlier revisions. |

Aggregates define consistency boundaries. Records can be read individually by identity. Retrieve old revisions, historical runs, and large artifacts on demand. Check identifies a `CheckRun` by its `checkId` and locates findings by `findingId`. A finding ID belongs to one check. A recheck matches the original subject and rule across records. See the [rule catalog domain model](2026-12-09-harness-rule-catalog.en.md) for the check model and subject identity.

### Entities, value objects, and relationships

| Entity | Identity and owner | Lifecycle or relationship |
|---|---|---|
| `CandidateRevision` | `changeId + revision`, owned by `Change` | Immutable content. Records the origin, target, diff, and write preconditions. Multiple evaluation plans can reference it independently. |
| `ChangeApplication` | Owned by `Change`. Allocate its `receiptId` when creating write intent. | Binds one candidate revision and records write intent, before and after fingerprints, and application and undo state. Expose the receipt only after confirming the write; undo uses that receipt to locate the same application. |
| `EvaluationRun` | `evaluationId + runId`, owned by `Evaluation` | One attempt to execute the full plan. Owns the trials started for its conditions and records status and overall verdicts. Retrying the same request returns the original run. An explicit rerun gets a new run. |
| `Trial` | `trialId` within an `EvaluationRun` | One scheduled baseline or candidate execution. Holds the tested version from the plan, execution status, and a reference to the execution record when available. Baseline and candidate executions in a comparison have separate trial identities. |
| `LessonRevision` | `lessonId + revision`, owned by `Lesson` | Records this revision's practice, applicability, known counterexamples, and primary evidence references. Multiple later candidates or evaluations can reference the same revision. |

Compare `WorkspaceScope`, `TaskSnapshot`, `EvaluationPlan`, `WritePreconditions`, and `EvidenceRef` by value. The task snapshot fixes inputs and the relative paths and fingerprints of relevant Harness files so the isolated copy can restore their layout. The plan fixes the snapshot, trial conditions, acceptance requirements, and lesson revisions. Write preconditions specify the expected fingerprints or absence of targets and dependencies. The run holds verdicts as value objects with trial and evidence references.

A change revision can appear in multiple evaluation plans. A plan has at least one `TrialSpec` and can observe a baseline alone, verify a candidate alone, or compare executions. Each attempt to execute the plan creates a run record. Each planned trial specification has its own trial when executed. Filled diamonds show internal entity ownership. Arrows show references.

```mermaid
classDiagram
    direction TB
    Change "1" *-- "1..*" CandidateRevision : owns
    Evaluation "0..*" --> "0..*" CandidateRevision : pins
    Evaluation "1" *-- "0..*" EvaluationRun : owns
    EvaluationRun "1" *-- "0..*" Trial : records
    Trial "0..1" --> "0..1" ExecutionRecord : cites
```

### Execution records, evidence, and aggregate handoffs

An `ExecutionRecord` is a read-only evidence record with its own reference. It fixes the observed scope, source, observed workspace and Harness state, trace and deliverable references, and known gaps. Actual tasks cite host record excerpts selected by the user; controlled trials cite their own execution records. The recorded evidence scope remains immutable, and later observations are stored in separate records. Source identity follows the [session event fact model](../../implemented/architecture/2026-10-04-event-foundation.en.md).

An `EvidenceRef` locates an event, excerpt, or artifact in an execution record, or identifies a check finding or user-confirmed material. Historical traces can support issue identification, recording a user correction, or candidate creation. Evaluation verdicts cite trials run under the frozen plan. A single historical observation can establish a user requirement or an improvement hypothesis, but improvement remains unconfirmed until verified by comparison.

| Evidence value object | Fixed information | Release task example |
|---|---|---|
| `ExecutionScope` | Workspace, source instance and session, event range, known coverage, and gaps. Record historical Harness versions when supported by evidence from that time. | The selected excerpt covers packaging through delivery. Record separately whether the host observed all relevant command results. |
| `Observation` | Observed subject, actual action or outcome, and source reference. A command start and a command completion are separate facts. | Observe that the packaging command exited with `0`. An absent installation check supports an omission only when the observed range covers the relevant command channel. |
| `UserCorrection` | Expectation explicitly stated by the user, its scope, and a reference to the source statement. | The user says to run installation verification as well. This can establish a release requirement for this workspace. |

| Handoff | References and constraints |
|---|---|
| Actual task execution → change or lesson | Cite observed behavior or a user correction by session and excerpt. Several candidates or lessons can cite the same observation. |
| Check → change | `checkId + findingId` supports a repair. The change keeps this reference and its own write preconditions. |
| Change → evaluation | `changeId + revision` identifies the candidate under test. The baseline uses the task snapshot, and each candidate uses the same snapshot with the specified revision applied. |
| Evaluation → change | A verdict cites the candidate revision and actual trial evidence. Before application, check the workspace, exact revision, user confirmation, and evidence required by the use case. The review query combines the candidate, verdicts, and receipt. |
| Check or evaluation → lesson → later task | A lesson revision cites check findings, trial evidence, or user corrections. A later candidate or plan pins the lesson revision and records which practice or acceptance condition it changed. |
| Change → recheck or post-application observation | The receipt identifies the applied revision and file fingerprint. A recheck reads the current workspace and produces a new observation record. |

The application service uses these relationships to read evidence and invoke aggregates. Durable write intent supports recovery across updates to workspace files and change records. Return references after their records can be read. TypeScript contracts generate public types, JSON Schema, and validators. The CLI returns byte-bounded summaries and evidence references. The [Check output decision](2026-12-10-check-output-contract.en.md) defines check scope, gaps, and output budgets.

### Candidate lifecycle and application

`Change` holds an `ImprovementGoal` value object. It describes the applicable task, behavior to improve, behavior to preserve, and supporting evidence. Independently evaluated approaches have separate `changeId` values and can share a goal. Iterating on one candidate creates a new `revision`. Changing the target behavior or behavior to preserve creates a new change. Changing how to gather evidence creates a new evaluation plan for the same candidate.

`CandidateRevision` holds a `WorkspaceEdit` and an improvement hypothesis. The edit records creation or replacement, the relative target path, the candidate content fingerprint, and `WritePreconditions`. The hypothesis states how the edit should affect the target behavior. For the release task, the goal is to verify installation before delivery and preserve successful packaging. One revision hypothesizes that adding installation verification after packaging in the release Skill will reduce omissions. Correcting a script reference can serve the same goal. Each revision gets its own evidence.

`ChangeApplication` fixes the candidate revision confirmed by the user and the observed state before and after the write. Review can query the latest evidence. Application binds the exact revision and the verdict it used. Undo follows the write recorded in the application.

1. **Create a candidate.** `propose` takes the user's goal, workspace, allowed edit scope, and selected evidence. It can also take a user-supplied edit. The first slice supports creating or replacing one `SKILL.md` file. Fix the relative target path, expected original fingerprint or absence, candidate content fingerprint, and required dependency preconditions. The path, operation, and preconditions contribute to the revision. Orchestration validates the edit scope and stores the candidate. When evidence is insufficient, return a draft or a reason to keep the current state.
2. **Review an exact revision.** `change_review` presents the target, diff, associated evidence, and unmet verification conditions. Edit a candidate against its expected current revision to create a new revision. Older revisions remain available for review with their own evidence. An evaluation can read a specified historical revision. Application must match the current applicable revision and its workspace preconditions.
3. **Confirm and write.** After the user confirms the displayed diff, a trusted entry invokes `change_apply`. Proposal and trial sessions use their own isolated directories. The write entry checks the revision, target, and dependencies under the workspace lock, stores write intent, performs the file operation, and saves the receipt. Creation requires an absent target and a file operation that prevents overwriting an existing path. A repeat application of a completed revision checks the written result and returns the original receipt.
4. **Recover or undo.** After an interrupted write, recover the record from the write intent and actual file state, or report a conflict. When the state is uncertain, preserve the files as they are rather than guessing. `change_undo` checks the receipt and current target, restores the original content for a replacement, or removes a file created by the change. Return a conflict if the user subsequently edited the target. Reuse bundled Node SQLite for the workspace lock, and store records and write intent in versioned JSON.

### Skill authoring and the artifact under test

Following Codex `skill-creator`, start from representative requests and expected deliverables. Check whether an existing Skill already covers the workflow before deciding to update it, add a reusable workflow, or keep it as it is. For the first slice, use the selected task excerpts, user corrections, and necessary artifacts as proposal inputs. Identify the decision each new instruction should affect and whether its source is a user convention or an observed run. Retain one-off practices as task evidence until later tasks establish applicability.

| Skill part | Authoring and runtime boundary |
|---|---|
| Discovery metadata | Match `name` to the directory and state the purpose and applicable requests in `description`. Use the target host's discovery order and format. Cite evidence for duplicate or shadowed entries in the same discovery scope. |
| `SKILL.md` body | State the user goal, consequential decisions, necessary constraints, and acceptance requirements. Keep behavior-changing guidance in the entry point and link to detail when needed. |
| `references/`, `scripts/`, and `assets/` | Propose resources when a concrete task demonstrates their value. The first slice freezes and mounts existing explicit dependencies. Adding resources or scripts requires a later multi-file candidate. Actual script execution requires its own authorization and verification scope. |
| Cases, reports, and lessons | Store these in Wombat's local data directory with revision and evidence references. The workspace Skill holds the material the agent needs to complete its task. |

For a new Skill, the baseline is the same workspace with the target Skill absent. For an update, the baseline uses the original Skill. Mount separate copies in the host's native layout with the same other visible instructions and discovered Skills. Restore declared dependencies from the snapshot and recheck them before applying. The initial `SKILL.md` limit applies to the Skill proposal entry. Check can still repair a deterministic issue in another existing workspace file through the same single-file write boundary. Creation may make the necessary directories within the verified discovery scope. The application record tracks only directories created by that application, and undo preserves any later user files.

#### Iterate on a Skill using artifact feedback

Anthropic Skill Creator starts from realistic requests and uses paired trials, artifact review, and feedback to guide the next revision. Wombat can start from a user-selected task excerpt or an existing draft. Freeze the task, revisions, and criteria before launch. Keep each iteration's own revision, results, and feedback. See the [references](../../REFERENCES.md) for the workflow and roles.

| Step | What Wombat shows the user |
|---|---|
| Define the intent | Extract the goal, corrections, required tools and materials, deliverables, and cases where the Skill should or should not activate. Reuse what the evidence establishes and ask only about gaps that affect behavior or acceptance. |
| Plan paired trials | Present realistic requests, inputs, the baseline and candidate, preservation criteria, and expected session count. Start paired trials under the same plan within the same execution window when feasible. Run them in parallel when isolation and budget allow. Otherwise, recheck the frozen conditions before each run. |
| Review this iteration's artifacts | Show the task, actual baseline and candidate artifacts, itemized verdicts, and necessary trace excerpts. Bind feedback to the trial, criterion, or artifact. Obtain the user's confirmation of the exact revision before applying it. |
| Diagnose and propose a revision | Use the differences and traces to identify issues in discovery metadata, instructions, materials, or criteria. An edit to the Skill creates a candidate revision. A change to criteria creates an evaluation plan. Rerun affected cases and retain the original results. End the iteration when the budget is exhausted, the user stops, or no testable hypothesis remains. |

#### Verify the trigger description separately

The `description` helps applicable requests find the Skill and reduces misrouting on nearby requests. Prepare representative prompts, near-miss prompts, and an independent holdout. Have the user or case owner confirm the expected behavior. When editing the description, hold the body, resources, model, host, and visible Skills fixed. Run natural requests against the baseline and candidate. Record correct activation, correct non-activation, missed activation, false activation, and unconfirmed cases using host evidence. Results from forced invocation support installation checks. Separate artifact criteria establish task completion.

For iterative description changes, select a candidate using development cases and then verify the selected revision on the holdout. If a later revision uses holdout results for editing, select fresh prompts for final confirmation. Set case counts, repeat counts, and deadlines from the task budget and host capabilities. Report evidence gaps when the host cannot distinguish discovery, loading, or use. Reuse the existing orchestration and evidence boundaries for case preparation, grading, blind comparison, and analysis.

### Evaluation planning, execution, and verdicts

| Evaluation model | Owner and responsibility | Release task example |
|---|---|---|
| `TrialSpec` | A plan value object that fixes the baseline snapshot or candidate revision, shared task inputs, and execution conditions for a trial. | Create two isolated copies from the same snapshot. Use the original Skill in one and the specified revision in the other. |
| `Criterion` | A plan value object with a plan-local key. Specifies the behavior to check, whether it is an improvement target or behavior to preserve, the observation method, and required evidence. | The improvement criterion checks for successful installation verification before delivery. The preservation criterion checks that the trial produced a usable installation package. |
| `CriterionResult` | A trial value object that binds one criterion to pass, fail, or unconfirmed, with evidence references. | A command start without a result leaves completion unconfirmed. A package inherited from the snapshot does not establish a successful build in this trial. |
| `ComparisonVerdict` | A run value object that aligns a frozen plan's criterion, candidate trial, and specified baseline. It cites the exact trials, candidate revision, and evidence. | A confirmed omission in the baseline followed by confirmed successful verification in the candidate supports improvement in this comparison. A candidate omission or packaging failure is recorded against its criterion. |

Determine execution completion and acceptance separately. When the baseline already passes an improvement criterion, the run does not reproduce the target issue; a passing candidate confirms only its own outcome, not an improvement. A preservation criterion that passes in the baseline and fails in the candidate indicates a regression. When either side lacks evidence, leave that comparison unconfirmed and retain the available trial result. Fix criteria and comparison rules before execution so historical verdicts retain their original acceptance conditions.

| Step | Design |
|---|---|
| Static checks | `check` can scan the current workspace or inspect a candidate revision in an isolated copy. Candidate checks resolve references in the target layout and report actual coverage, missing dependencies, and uncertainty. After applying a configuration repair, `recheck` uses the original workspace, subject, and rule correspondence. |
| Freeze the plan | `evaluation_plan` takes the behavior to observe or verify. Fix the baseline, candidate revisions, or both according to the use case. Resolve required host capabilities. Fix the task snapshot, host and model, allowed permissions, independent checks, lesson references, and budget. Present planned sessions and capability gaps so the user can see scope and cost before execution. |
| Verify one candidate | Load the candidate Skill in a fresh isolated session using the target host's real directory layout, observing discovery, triggering, and the deliverable separately. The representative task states the business goal without forcing a manual trigger, preserving normal Skill triggering. Confirm loading or triggering only when the host supplies corresponding evidence. |
| Baseline comparison | Prepare independent copies from one task snapshot. Run the baseline and candidate with the same model, host version, configuration, and permissions. Keep task inputs and acceptance conditions fixed. The Harness change is the controlled variable. Multiple candidates share the pinned baseline. A later plan can explicitly reference an earlier baseline trial when the task snapshot, host conditions, criteria, and lesson revisions match and the trial and its evidence still verify. The verdict cites the original trial identity. Add a trial when composition produces a new revision. |
| Run and recover | `evaluation_run` starts and records an execution from the frozen plan. `evaluation_status` returns the plan, run state, and evidence references. A plan has at most one active execution. Orchestration forwards cancellation and timeouts to the host and cleans up temporary resources. Interrupted runs retain completed evidence. Replan when the host version, material, checks, or tested revision changes. |
| Independent verdicts | TypeScript checks evidence against predefined conditions, such as command completion events, exit status, and actual artifacts. Report target improvements, regressions in behavior to preserve, and insufficient evidence separately. If the baseline does not reproduce the issue, mark improvement for that issue as unconfirmed. Configuration evidence, host observations, and comparison results support their respective conclusions. |
| Observe after application | Use the receipt and current file fingerprint to identify the applied subject. Query the host for available discovery or load observations in the actual workspace and record sources and gaps. Trial results retain the scope of the candidate copy. Post-application task verification runs in an isolated copy. |

Record plan state separately from execution outcome. A ready plan can start a run. A running record can complete, fail, be canceled, or be interrupted. Retrying the same request returns the original run and its current state. An explicit rerun creates a new run record. Orchestration runs a plan when the required capabilities are available. Configuration repairs can proceed to review with the corresponding rule evidence. Skill proposals remain drafts when the agreed runtime evidence is missing.

#### Partial artifacts and recovery

For each trial, record how the host stopped, the actual artifacts and their fingerprints, and each criterion outcome. A file left after a timeout, cancellation, or crash can inform diagnosis and appear as a partial artifact. Final selection that requires normal completion or required deliverables admits only trials that meet those conditions. Record an evidence gap when the host's termination state is unknown.

An explicit resume continues the original run when the frozen task snapshot, candidate revisions, host conditions, criteria, and lesson versions still match. Reuse a trial with a completion record and verifiable evidence and artifact fingerprints. Retain the prior state and cause if trial evidence is missing or damaged. If the budget permits, repeat only the affected trials with new trial identities and preserve earlier attempts. An explicit rerun starts a new run, and a change to frozen conditions requires a new plan. The recovery record identifies reused trials and the evidence for reusing them.

#### Cases, evidence, and stopping conditions

Each case pairs a representative request and authorized inputs with target and preservation criteria and their sources. Freeze the criteria before running trials. The Executor receives the task and allowed materials. The Evaluation layer holds the reference answers, expected fingerprints, and grading rules. Use ordinary requests to observe natural Skill activation and similar out-of-scope requests to detect misrouting. An explicit invocation can diagnose the installation and supports a verdict for that invocation mode.

| Verification question | Evidence and verdict |
|---|---|
| Can the host discover the Skill? | Record the static entry separately from discovery in a fresh host session. Names, paths, and file presence support their respective discovery facts. |
| Does the task use the Skill? | Require actual loading or activation evidence from the applicable host. Mark activation unconfirmed when that evidence is unavailable. |
| Does the task finish and preserve expected behavior? | Check command completion events and artifacts from this run. Verify artifact content where required. Keep existing files, command starts, and executor claims as evidence with limited scope. |
| Which open-ended result is more suitable? | When needed, a person or independent agent compares anonymous artifacts against predefined criteria and records reasons and sources. Required criteria still need their own supporting evidence. |

In the first slice, default to one baseline and one candidate per case that needs behavioral comparison. Record allowed session counts, per-session and total deadlines, and material scope before launch. One matched pair supports a verdict for this task under these conditions. When results vary, the baseline fails to reproduce the issue, or a required criterion lacks evidence, retain the individual outcomes and let the user decide whether to extend the budget. A defined candidate can proceed directly to verification. Composition applies when multiple candidates have comparable evidence. A new composite requires verification of its own revision.

### Orchestration and lesson feedback

#### Agent invocation contracts

The main Wombat Skill interprets requests, presents trial plans, evidence, and diffs, and collects user confirmation. The TypeScript application service orchestrates each use case. Each row defines one role handoff. TypeScript runs deterministic rules and checks. Other roles use host sessions as needed. The current session can also submit proposals, compositions, and suggested lessons under the same contract. Record the current session as the source in that case. Execution, independent grading, and blind comparison each use their own sessions.

| Agent | When to invoke | Visible inputs | Deliverable and recipient |
|---|---|---|---|
| Proposer | The user wants an approach, and a finding, correction, or baseline observation needs interpretation. With an exact revision or a repair determined by a rule, continue directly to the applicable flow. | Improvement goal, behavior to preserve, allowed file scope, relevant original Harness content, authorized evidence excerpts, and applicable lesson revisions. | Candidate direction, reviewable diff, a hypothesis for the behavioral effect, evidence references, gaps, and suggested verification. It can recommend keeping the current state. The application service checks scope and derives `WritePreconditions` from actual files. `Change` stores the revision. Suggested criteria enter the plan only if adopted during evaluation planning. |
| Executor | `Evaluation` has frozen the plan and the host can run it. Start an independent trial for each `TrialSpec`, whether to observe the baseline, verify a candidate, or run a matched pair. | Representative task, frozen materials, assigned Harness files, and session tools and budget. Each trial has its own writable copy. Isolate answer keys, grading rules, proposal rationale, and the other trial's context. | Task response and actual deliverables. The adapter independently collects events, artifact fingerprints, and observation gaps in the `ExecutionRecord` for that `Trial`. The Executor's self-report is recorded as a message. |
| Grader | The trial evidence has been collected, and a frozen criterion needs semantic or content judgment. Evaluate criteria directly when rules, command events, or structured reads suffice. | Task requirements, frozen grading instructions, artifacts, and scoped trace excerpts relevant to the criteria for a single trial. Isolate the other trial's result, the candidate diff, and the expected effect. | A suggested pass, fail, or unconfirmed outcome for each criterion ID, with evidence locations, reasons, and gaps. It can separately flag unsupported artifact claims or weak criteria for the next plan. `Evaluation` validates references and evidence types before saving a `CriterionResult`. |
| Comparator | Both artifacts in a pair are readable, and the plan specifies an open-ended quality comparison. It can run in parallel with grading. | Common task, frozen quality dimensions, and artifacts with neutral labels. Orchestration assigns labels independently, keeps the mapping, and isolates paths, metadata, traces, diffs, and known verdicts that could reveal identity. | A quality judgment per dimension, a preference or explanation of why the artifacts cannot be distinguished, and references to the anonymous artifacts. The application service saves the review before restoring identities. This result supplements the comparison. Required criteria still depend on their own `CriterionResult` values. |
| Composer | Several revisions have sufficient per-criterion comparison evidence, and the user needs a choice or combination. A single candidate can go directly to review. | Goal and behavior to preserve, baseline, exact revisions and diffs, comparison verdicts, and supporting evidence. If used, include the saved blind review with identities restored. | Recommendation to keep the baseline, adopt an existing revision, or propose a new diff. Give supporting evidence, regressions, and uncertainties per item. An existing revision keeps its evidence. `Change` stores any combined content as a new revision. `Evaluation` verifies that revision separately. |
| Reflector | The user selects a correction to record as a convention, or a completed comparison yields a reusable observation. Include adoption, rejection, or recheck results when available. | Authorized user correction, or the relevant revision diffs, unblinded review, trace excerpts, criterion outcomes, user feedback, and adoption reasons from the round. | Separate sourced observations, possible explanations, and follow-up changes to test. It can suggest a workspace convention or scoped lesson with evidence, prerequisites, counterexamples, and gaps. After validation by the application service, `Lesson` records a suggestion for review. Explanations and proposed criteria can inform the next proposal or plan. |

#### Two candidate directions

Harness² Propose starts from a reference execution and looks for two kinds of edits, one for reusable behavior across domains and one specific to the current domain. Wombat uses these as candidate directions for the same Proposer role. The reference execution shows behavior. Subsequent evaluation checks whether the deliverable is correct. See [references](../../REFERENCES.md) for the paper.

| Candidate direction | When to propose and evidence required | Deliverable and verification |
|---|---|---|
| Invariant | The reference execution exposes a process weakness that could recur across tasks, such as missing planning, unsuitable tool use, or omitted pre-delivery checks. Use an event, trace, or artifact that shows the behavior. | Propose a general execution step, such as to check actual deliverables against each user requirement before delivery. Supply a diff, evidence, applicability, and an observable hypothesis. Try the lesson on a later independent task and use the result to confirm applicability. |
| Domain-specific | The problem comes from knowledge, procedure, a workspace convention, or a deliverable requirement for the current task. Use a user correction, rule finding, or authorized material from the task. | Propose a scoped instruction or Skill edit, such as to list the sources used in the monthly report body in its appendix. Supply a diff, the source of the requirement, applicable cases, and a similar out-of-scope case. Verify the improvement goal and behavior to preserve in a trial of the target task. |

During exploration, the application service establishes the reference execution and goal, then selects one or both directions based on evidence and budget. When both hypotheses have support, start an independent Proposer session for each direction. Each reads the same workspace snapshot and reference execution evidence and receives the task for its direction alone. Keep each session's proposal and diff out of the other session. After both candidates are ready, compare each against the baseline under one frozen plan. Each candidate retains its own hypothesis, evidence, and revision. If evidence supports one direction, verify that candidate directly. Deterministic repairs and existing exact revisions use their respective entries. After the trials, the Composer can review both candidate diffs and their corresponding traces, artifacts, and verdicts. Composition adopts edits supported by the comparisons and verifies any new revision again.

#### Subagents, grading, and context isolation

Follow the Anthropic Skill Creator separation between itemized grading, anonymous comparison, and analysis after unblinding. Wombat assigns analysis after unblinding to the Reflector and evidence-based revision selection and composition to the Composer. Blind comparison can yield a tie. When both trials have the same outcomes for required criteria, the blind review still supports only this round's open-ended quality judgment. When evidence and comparison are inconclusive, reflection can still record a user convention or suggest a hypothesis to test. See [references](../../REFERENCES.md) for the source role definitions.

1. **Dispatch.** The application service selects authorized inputs for the role and resolves them to read-only materials and allowed references. It binds the workspace, role, applicable plan, trial or revision, and output contract. Sessions use the host, permissions, deadline, and output limit in the frozen plan where applicable. Each independent review or suggestion session receives only the materials required for its role. The Proposer and Composer use isolated directories if they need to edit. Trial inputs exclude review materials. Role handoffs go through the application service.
2. **Receive.** The application service validates structure, scope, ownership, and evidence references. Domain entries control state changes. Report invalid output, references outside scope, or unsupported conclusions, and keep confirmed results. A required criterion remains unconfirmed when the required host event is missing. Keep evidence already collected on cancellation or timeout. Incomplete role output cannot complete a verdict. A permitted retry reuses frozen inputs, records a new attempt, and accepts only results that are still current. Use a new plan when inputs, criteria, or the revision under test change.
3. **Handle missing capabilities.** If the host cannot isolate a session or collect required evidence, keep the candidate and existing results, and identify the step affected. If identities cannot be hidden reliably, report that blind review is unavailable. The user can review with identities visible. The user can also grade a content criterion under the same requirements. Record the reviewer and the evidence sources. Human review cannot establish an unobserved host event. Switching hosts requires a new evaluation plan for the affected validation, following the host selection rules.
4. **Confirm and reuse.** The main Skill or CLI shows the exact revision, required criteria, optional reviews, and evidence gaps. Once the user confirms the revision and it meets application requirements, `Change` applies it subject to write preconditions. Change approval and confirmation of a reusable lesson each target their own revision. Later tasks read confirmed lessons based on applicability.

#### Final selection and successive trials

The Composer recommends an existing revision or supplies a new diff. Save a new diff as a revision and freeze a follow-up plan. Run and evaluate the revision under matching conditions before it enters final selection with other tested revisions. Evaluation checks comparability using the task snapshot, host conditions, criteria, and baseline evidence, then records recommendation status and reasons by version. A recommended revision needs its own evidence of target improvement, satisfaction of required criteria, and no regression in behavior to preserve. Blind review can compare open-ended quality among eligible revisions. If the evidence cannot rank them, present the eligible revisions together for the user to choose. Selection returns an exact tested revision and reasons, then uses the existing confirmation entry in the main Skill or CLI. When the composition regresses, an eligible original candidate can be selected. When evidence supports no candidate, recommend keeping the baseline and report baseline issues, regressions, or unconfirmed outcomes. A single eligible candidate can go directly to user review.

For successive trials, set a budget for rounds, sessions, and deadlines before launch. Start the next isolated trial round from the selected and verified revision. Preserve the original baseline, trials from each round, and adoption and rejection reasons. Identify whether each comparison uses the original baseline or the starting revision for that round. Freeze a plan for each new candidate and keep the task snapshot, independent criteria, host conditions, and pinned lesson revisions. Keep or return to the current revision, an earlier revision, or the original baseline when evidence favors it, and record why. Stop at the budget limit, on user request, or when there is no new testable hypothesis. Confirm any write to the actual workspace through the shared application entry.

#### Orchestration by use case

| User intent | Orchestration |
|---|---|
| Investigate and repair a known configuration issue | Run rules and retrieve evidence. When rules determine a repair, produce a candidate for review, apply it after authorization, and recheck. |
| Turn a correction into a Skill | Read evidence from the selected `ExecutionRecord` and ask the Proposer for a candidate. Check verifies candidate references. The Executor runs the representative task. Keep the candidate as a draft when required host capabilities or evidence are missing. When the user wants to record a convention, the Reflector can use the correction directly. |
| Determine whether an existing change helps | Create an evaluation plan from the existing revision. The Executor runs the baseline and candidate separately. Evaluation runs the planned rules, grading, and optional blind comparison, then saves the verdict. The user reviews the revision diff and its evidence. |
| Explore ways to improve | When needed, observe the baseline in a separate trial and give the record to the Proposer to help identify the problem. After proposing candidates, freeze a comparison plan and run trials within budget. When several approaches can be compared, run composition, verify any new revision, and proceed to final selection. The user decides whether to apply the verified revision. |

For example, the user wants the monthly report Skill to retain a source appendix. The Proposer reads the selected correction and the old workflow, then supplies a candidate and a hypothesis. Two isolated Executor sessions each receive their own workspace copy and the same month's materials. Evaluation checks the files and sources it can read in structured form, then asks the Grader to review the report body and appendix. If the plan calls for a readability comparison, the Comparator separately reads anonymous reports. The main Skill presents the exact revision and evidence. A single candidate goes directly to review. After the round, the Reflector draws a reusable lesson from the results and user feedback for testing in a later task with another month's materials.

A `LessonRevision` includes applicability, a reusable practice, known counterexamples, and its basis. Distinguish user conventions from comparison observations. A user convention can establish that this workspace requires installation verification before release. A comparison observation can add which behaviors changed after the Skill step was added for this task type. Each retains its own scope.

A `LessonUse` value object in a later candidate or plan binds the exact lesson revision and identifies the proposal practice or acceptance criterion it changed. Filter by workspace, task conditions, and Harness component. Record use when the lesson informs a candidate or plan. Preserve the scope and reasons for failed attempts. Rule suggestions ship after review and fixture acceptance.

#### Attribute observations to edits

The Reflector reads authorized evidence for the original baseline, the revision at the start of the round, invariant and domain-specific candidates, combined and rejected versions, and the reasons for composition and selection. For each identifiable file or component, record the revision, exact diff, compared trials, observed behavior, and evidence locations. Distinguish helped, hurt, no observed change, and effect cannot be attributed. Report no observed change when observation coverage is sufficient. When several edits occur together and the trials cannot isolate their effects, record the difference for the tested combination and leave the individual effects unknown.

The application service validates the Reflector's suggestions and retains the analysis for review with references to revisions and trials. A user-confirmed convention can become a lesson based on the correction. A trial-based lesson requires analysis and original evidence that support the proposed practice and its prerequisites. Use the selection result as evidence of which artifact was chosen and use execution contrasts for attribution. When attribution or evidence is insufficient, retain the observation or hypothesis and leave the lesson pending. An independently supported edit from a rejected candidate can still inform a lesson.

#### Confirm, use, and retire lessons

A `LessonRevision` can represent an explicit user convention, a single trial observation, or a practice verified on an independent held-out task. A user-confirmed convention can constrain the applicable workspace immediately. Comparison evidence supports a claim under the observed conditions and revision. Reflection first returns a lesson for review with resolvable evidence, applicability, and conditions that could invalidate the claim. Show the lesson to the user when it first becomes eligible for reuse. Keep the draft and its reason when references cannot be resolved or applicability is unclear.

For later tasks, filter by workspace, task conditions, target component, and host capabilities. Read a small set of confirmed lessons as needed. Current user instructions take precedence. Surface conflicts for confirmation if applicability does not resolve them. Undo, dependency changes, or unavailable evidence trigger a new applicability check. Suspend revisions whose conditions no longer hold and retain their sources. Existing plans keep the lesson revision and original evidence. Before executing a saved plan, check that its prerequisites still hold.

A lesson can reference a specific verified Harness component, such as a Skill checklist or an acceptance procedure. Record the exact candidate revision, component location and content fingerprint, applicable host and inputs, and dependency prerequisites. A later proposal reads that version on demand, includes the selected material in its candidate diff or proposed plan, and records the source, adaptation, and applicability check. Recheck paths, sources, and dependencies for the current workspace. Review and verify the resulting diff or plan for the new task. If the component version cannot be read or its prerequisites no longer hold, report the gap and skip its reuse.

Use a later month's held-out materials to test the lesson. First record the changes in candidate diffs and plan choices with and without the lesson. Run the resulting candidates in both conditions and apply the same independent criteria to the source appendix, report accuracy, and behavior to preserve. Report an effect on the proposal when that is the available evidence. Confirm an effect on the held-out task when its artifacts or behavior support the claim. Use a request outside the lesson's conditions to verify that it stays out of context.

### Multi-host integration

#### Host roles in a use case

The default use case starts from a plugin or Skill in the current host. It checks and verifies the Harness in the current workspace and improves it after the user confirms the change. For example, a user in Codex can ask to turn the release workflow they just used into a Skill. Wombat uses that workspace and the session material selected by the user, prepares a candidate in the Codex layout, and verifies it in new Codex sessions. Later tasks retrieve lessons by workspace and applicability.

| Purpose | Where it is bound | Meaning in the use case |
|---|---|---|
| Request entry | Application request | A plugin or Skill supplies the current workspace, working directory, and host. A standalone CLI can specify the host or use a project default. |
| Evidence source | `ExecutionScope` | Prefer user-selected sessions from the current host. Evidence may also come from another host record that the user explicitly selects. Evidence retains its original session and event scope. |
| Configuration target | Check scope or change candidate | Interpret the Harness that the current host uses in the workspace by default. When several configurations need to be checked, check each requested format and report its coverage. |
| Session execution | Agent invocation and `EvaluationPlan` | The same host performs each role by default. The evaluation plan uses `HostBinding` to fix the target host. The baseline and candidate share the binding and start separate isolated sessions. |

`HostBinding` is a value object that fixes the host and its version, adapter revision, platform, model, provider and relevant reasoning settings, configuration and effective permissions, and workspace layout mapping. The mapping relates project-relative paths to real host entry points in the isolated copy. Evidence retains the original file, revision, and observation position. The plan records the observation capabilities needed for acceptance. Each `Trial` records its actual session and isolated directory identities.

#### Adapter ports and capabilities

| Port | Input | Facts or results |
|---|---|---|
| Workspace interpretation | Configuration format, workspace scope, working directory, and selected version | Instructions, Skills, Hooks, workflow entry points, references, and coverage gaps. Parsers own host syntax and discovery order. Check rules consume typed facts. |
| Evidence reading | User-selected historical records, read-only host observations, or events from the current trial | `Observation` values with sources and scope. Distinguish static discovery, actual loading, task triggering, and command completion. Report observed absences separately from events that could not be observed. |
| Role suggestions and reviews | Role task, authorized materials, edit scope, and output contract from the application service | Proposal, grading, blind comparison, composition, or suggested lesson. The adapter handles the host session protocol. Domain entries validate results. |
| Isolated trials | Frozen `TrialSpec` and `HostBinding` | Set up a copy in the target host's layout, check actual configuration and permissions, start and close the session, and collect artifacts and an `ExecutionRecord`. The adapter handles cancellation, timeouts, and cleanup. |

Qualify each adapter by version, platform, and capability. The application service derives the required capabilities from the use case and each `Criterion`. It then checks the qualified range and the current environment. Structural checks use read capabilities. Skill loading requires evidence of actual loading. Command completion requires the command identity and result. A host can first support configuration reading and later support historical evidence, loading observations, or isolated execution.

#### Selection and verification order

1. Resolve the workspace, working directory, and target host, then check the capabilities required by the use case. A standalone CLI without a target can report static checks for the selected scope. Runtime verification requires a resolved target. A ready plan records that target and its available capabilities.
2. Check `HostBinding` again before starting the trial. If a required capability is unavailable or effective configuration has drifted, report the cause and retain the candidate and existing evidence. Create a new plan after the user explicitly chooses a different host, model, or permissions.
3. When the user requests verification on another host, create an additional plan and evaluate behavior for that host. Verdicts for shared instructions or Skills identify the targets actually tested. When a target uses a host-specific layout or format, evidence cites its exact revision.

First complete the improvement flow from the Codex plugin in its workspace. Then qualify another host's own workspace flow with the same synthetic release task. DSH Bundle read-only checks continue to use configuration parsing and rules. Qualify runtime verification separately according to available evidence and isolation capabilities.

### Migration and delivery order

On delivery, this decision supersedes the trial-specific write design in the [Harness improvement proposal](../product/2026-11-20-harness-improvement.en.md), which owns product positioning, use-case acceptance, and platform limits. The [basic checks proposal](../product/2026-12-09-workspace-harness-checks.en.md) owns rule coverage. Reuse the existing TypeScript implementations for checks, trials, and writes.

1. **Independent candidates and writes.** Extend `workspace-changes.ts` so a change can reference multiple fixed revisions. Deliver single-file creation, replacement, review, and recoverable undo first. Exercise the shared entry with Check's existing repair path.
2. **Verify Skills in their real layout.** Reuse isolated execution and independent acceptance from `codex/task-trial.ts`. Separate editing from task execution. The verifier takes the selected candidate revision and uses a temporary workspace to verify discovery, triggering, and a deliverable with the actual `SKILL.md`. Host capability reports describe current Codex trial platform limits.
3. **Single-candidate comparison.** Run the baseline and candidate on the same release case. Check whether installation verification runs when previously missed and whether normal packaging still works.
4. **Migrate the four task executions and the decision.** Use the new entry to run the baseline, invariant candidate, domain-specific candidate, and composition. Use separate sessions for the two proposals. Verify final selection, attribution by edit, partial artifacts, and recovery. Use two trial rounds to verify how a revision carries forward and how to return to an earlier one.
5. **Lesson feedback and component reuse.** Derive a sourced lesson and component reference from verification results. Use a held-out non-coding task to check both the effect on the next proposal and any improvement in the artifact or behavior.

#### Transition from current entry points

Retain the single main Skill in `plugin/` and the `wombat system call --json` delivery entry. First reuse conflict checks and write intent in `workspace-changes.ts` and isolated execution and evidence collection in `codex/task-trial.ts`. Keep the current `trial_*` workflow and the existing recheck or undo path for readable records. Version the new candidate and evaluation formats independently. Keep unsupported storage unchanged and report what could not be read. The public action contracts remain owned by TypeScript and its generated validators.

Start acceptance with a controlled synthetic task through the installed plugin and structured CLI. Repeat with a file task outside coding. For example, turn the correction that a monthly report needs a source appendix into a workspace Skill. Verify the appendix contents and that the body remains correct. Hold back another month's materials for cross-task verification and use a formatting-only request to check misrouting. Show the version, evidence, and confirmed outcomes separately for the release task and the file task.

## Alternatives considered

The current trial can keep the candidate, runs, and acceptance results in one record to reuse the existing flow, but that couples candidates from Check or user edits to the trial lifecycle. Separating candidate revisions, evaluation plans, and run records lets each use case request verification on demand while retaining historical evidence. The tradeoff is that orchestration must check reference and revision consistency during planning, application, and recovery, while a shared entry centralizes writes and undo.

## Acceptance criteria

- Deliver an end-to-end slice with Codex and a synthetic release project. Use `workflow.entry` to locate a broken script reference, then use the shared path to review, apply, recheck the same subject, and undo. Cover a target changed after review and an interrupted write.
- Create or update a release Skill from a selected successful task. Verify discovery, triggering, and the deliverable in a new session. Review and write the candidate through the same change path.
- Run a baseline and candidate for missed installation verification. Compare evidence of installation verification and normal packaging. A later Skill update or trial plan cites the lesson and shows which candidate or check it changed.
- Verify that rules alone can repair and recheck a broken reference. Verify direct comparison of a single candidate and rerun a composition that produces a new revision. Link rule and trial evidence to the checked snapshot and candidate revision.
- Take the same change revision through evaluation, review, and application. After a new revision is issued, evidence remains with the old revision and an application request for that revision returns a conflict. For a new Skill, require the target to be absent before creation and restore that state on undo.
- Submit the same run request concurrently and verify that it starts one evaluation. After cancellation or interruption, retrieve evidence already collected. Verify that a rerun has a separate identity and that snapshot or host drift requires a new plan.
- Simulate a trial that writes a file before timing out or crashing. Verify that the partial artifact is available for diagnosis and the host termination reason is visible. During recovery, change task materials, the candidate revision, host conditions, or an artifact fingerprint. Verify when each change requires a new plan or repeating an invalid trial under the original plan. Reuse each trial with verifiable evidence once and retain the earlier attempt when repeating a trial.
- Simulate a host that provides discovery evidence alone, a baseline that does not reproduce the issue, and a candidate that regresses. Verify that the conclusions reference the correct evidence and inform review and lesson feedback.
- Exercise rule repair and Skill improvement through each context's public interface. Verify that check results and Agent outputs enter through their designated interfaces, that a verdict for a different workspace or revision cannot support application, and that a post-application recheck links the original finding to the new result.
- Put one revision in two evaluation plans and run one plan twice. Verify that both runs own their baseline and candidate trials, and that verdicts resolve to traces or artifacts for the correct trials. Revise a referenced lesson and verify that the original plan can still read the lesson revision it pinned.
- Create a candidate from a task record where the user requested installation verification. Verify that the candidate points to the original excerpt and the improvement remains unconfirmed before comparison. After comparison, the verdict cites new trial evidence and the proposal still resolves to the original correction.
- For the same candidate, provide a complete command result, a start event alone, and an old package in the snapshot in separate fixtures. Verify that the criteria distinguish a confirmed pass from insufficient evidence and report a confirmed packaging failure separately as a regression.
- Use one user convention and one lesson from a comparison to produce a later plan. Verify that both sources can be queried separately and that the use record includes lessons that changed candidate content or a criterion.
- Use controlled outputs for each role to verify invocation timing and recipients. A deterministic repair makes zero Agent calls. An existing single candidate can proceed directly to the Executor. When the Executor claims success and the host lacks command completion evidence, the criterion remains unconfirmed. When composition creates a new revision, verify that existing verdicts remain tied to the original revision. Given a user correction alone, the Reflector can produce a convention that cites its source.
- Use one monthly report reference execution to propose two independent candidates, one to check deliverables against a checklist before delivery and one to list sources from the report body in its appendix. Verify that the Proposer sessions start from the same reference evidence and cannot see each other's diffs. Verify that each revision has its own hypothesis, evidence, and comparison verdict. Cover a case that supports only one direction. If composition adopts both edits, verify that the combined revision has its own trial evidence.
- Request baseline observation before creating a candidate. Verify that only one baseline trial starts and that the proposal can cite its execution record. After creating a candidate, make a comparison plan for the baseline and candidate. The improvement verdict cites results from trials under that plan.
- Verify the migration's four task executions through the installed plugin and structured CLI. Check that invariant and domain-specific proposals are dispatched separately and that each trial is bound to its actual revision or baseline. Regress a required criterion in the composition and verify that the recommendation can return to a supported original candidate. Remove necessary evidence from all candidates and verify that the recommendation keeps the baseline and identifies the gap.
- Run two successive trial rounds and start the second round's isolated copy from the revision chosen in the first. Verify that the original baseline, both rounds' evidence, and pinned lessons are traceable. Regress the second revision and verify that the workflow can return to the earlier revision. Verify that a lesson confirmed in this task is available to later tasks.
- Request an improvement from the current host's Skill in a project that has configurations for two hosts. Verify that the candidate targets the current host's workspace configuration, trials use isolated sessions in that host, and the lesson returns to the workspace. Simulate a current host with configuration and discovery capabilities alone while another host can run trials. Verify that the candidate remains pending verification and that the gap is reported.
- Explicitly select a second verification host, verifying that the original evidence source, target configuration format, and execution host are recorded separately. Verify that host version drift before startup preserves the original plan's evidence, and that both hosts verify and judge the change independently.
- Establish separate baselines for creating and updating a Skill. Verify discovery in the target host's native layout, and confirm the baseline retains its original configuration. Test normal requests, similar out-of-scope requests, and explicit invocation separately for activation, misrouting, and installation.
- Run independent baseline and candidate sessions from the same frozen materials. Verify that the Executor cannot see expected answers, the other run's trace, or the proposal verdict. Keep required criteria unconfirmed when evidence is missing.
- Use the Grader for a content criterion from one trial and skip the model for a deterministic rule. Simulate an Executor claim, a reference to the other trial, and an out-of-scope artifact reference. Verify that only resolvable references from the graded trial that support the criterion are accepted. Record gaps in criteria separately and preserve this round's criteria and outcomes.
- Send anonymous artifacts for the planned blind comparison. Verify that the inputs omit identity mapping, traces, diffs, and prior verdicts, and that the review is saved before unblinding. Use a high-quality artifact that lacks a required attachment to verify that preference cannot change the criterion outcome. Simulate infeasible anonymization or unavailable session isolation and verify that the flow records the gap and preserves existing evidence.
- Give the Reflector unblinded artifacts, diffs, and traces. Verify that the suggested lesson separates observations from hypotheses and becomes available to later tasks after its revision is confirmed. Simulate a role timeout, retry, and late result. Verify that collected evidence remains available and that a late result cannot overwrite the latest state.
- Verify the report example through the installed entry. A generated Skill adds the source appendix and preserves the correct report body. Recheck or undo by receipt, preserving later user edits and validating the restored file state.
- Improve behavior with an isolated edit from a rejected candidate. Include two edits in the chosen revision whose individual effects cannot be separated. Verify that reflection records evidence for each edit and suggests a lesson for supported practices. If all observations lack attribution, keep the analysis record.
- Reuse this month's verified source checklist by component reference in a held-out report task for another month. Check the version, content fingerprint, and adaptation diff. Compare candidate or plan choices with and without the lesson, then evaluate actual reports against the same independent criteria. Cover conflicting conditions, unavailable materials, and unrelated tasks, with reuse skipped and historical references retained.
- Run the new entry in a workspace with legacy trial reports and undo receipts. Verify that an unknown storage format causes no writes or deletion, and that existing records retain their original contracts.
- Review artifacts in two rounds for the same Skill change. Trace feedback to the first revision and artifact, and verify that the second round uses a new revision. If feedback changes a criterion, require a new plan and retain the original verdict.
- Edit only the trigger description and keep the body and resources fixed. Compare baseline and candidate on normal, near-miss, and unused held-out requests. Report missed activation, false activation, and insufficient evidence separately. Keep artifact acceptance independent.

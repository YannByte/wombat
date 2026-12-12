# Decision note: Detailed Harness RSI framework design

[中文](2026-12-11-harness-rsi-framework-design.md) | English

Status: proposed

## Problem

The [workspace Harness RSI application architecture](2026-12-09-harness-rsi-application-architecture.en.md) defines the two levels of improvement, module boundaries, six Agent responsibilities, and host selection. Checks, Skill creation, and behavior comparisons need shared change semantics along with separate evidence and execution records. This proposal defines the core domain model, candidate lifecycle, evaluation state machine, multi-host ports, and five-slice delivery order, while Skill-specific rules and multi-role orchestration details live in two companion proposals.

## Proposal

### Two loops for execution and improvement

Harness² separates Propose–Probe–Compose within a single task from lesson reuse across tasks. Within a task, Wombat runs the baseline and candidate on the same inputs and selects a verified revision based on observed behavior; after review, only lessons backed by evidence and applicability conditions carry forward into later improvements. Workspace instructions, Skills, and settings form the execution Harness, while the Wombat Skill and application orchestration form the improvement Harness that selects materials, plans evaluations, and retrieves lessons. Both loops share workspace identity, candidate revisions, and evidence references. See the [references](../../REFERENCES.md) for the research and upstream implementation.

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

Each evaluation freezes the workspace snapshot, host and model, criteria, candidate revision, and lesson revisions; successive trials for the same task also keep the lesson set fixed, so newly confirmed lessons apply only to later tasks. If the user explicitly modifies the goal, constraints, or acceptance criteria during review, that constitutes an explicit change to frozen conditions and creates a new evaluation plan while preserving the original plan record. Model-generated proposals, compositions, and reflections enter TypeScript validation as structured suggestions; workspace writes always require user confirmation of the exact revision, while Wombat's own rules, permissions, and main Skill remain governed by the project's delivery process.

### Subdomains and bounded contexts

The core domain uses evidence to improve the current workspace's Harness and consists of three bounded contexts: changes, evaluation, and lessons. Workspace checks are a supporting subdomain using the existing rule model; they can run independently and supply findings, verdicts, and repair suggestions to the core domain.

| Bounded context | Authority and public contract |
|---|---|
| Workspace checks | Own check scope, rules, findings, and recheck correspondence, publishing check records and suggested repairs under the [rule catalog domain model](2026-12-09-harness-rule-catalog.en.md). The application layer converts selected repair suggestions into change candidates. |
| Harness changes | Own candidate revisions, review, rollback selection, application, and undo. Expose a specified revision and its write preconditions to evaluation, accept revision-bound verification verdicts, and provide receipts for rechecks and post-application observations. |
| Task evaluation | Own task snapshots, plans, trials, independent verdicts, and comparability checks. Read the exact candidate revision and relevant evidence, freeze conditions, execute through host ports, and publish revision- and run-bound verdicts and evidence references. |
| Lessons | Own lesson extraction, filtering, reuse, and retirement. Read user corrections, run outcomes, and adoption or rejection reasons, supplying applicable lessons and their sources to later proposals and evaluation plans. |

The application layer in `engine/src/application/` orchestrates the four in-process domain modules—`check/`, `change/`, `evaluation/`, and `lesson/`—under `engine/src/domains/`, exchanging only public commands, results, and stable references across boundaries. Host adapters under `engine/src/hosts/` implement `ports.ts` to translate host-specific directory layouts, session events, and artifacts into domain facts or observations; files, processes, clocks, and local storage live under `engine/src/infra/`, while public contracts, generated types, and validators live in `protocol/` (`@wombat/protocol`, free of Node dependencies).

### Aggregates and consistency boundaries

The core domain uses three independently mutable aggregates, while checks use a read-only record model. Aggregate roots control state changes within their boundaries, referencing other aggregates only by identity or versioned reference while the application service coordinates across them.

| Aggregate root | Internal entities | Invariants |
|---|---|---|
| `Change`, identified by `changeId` | One or more `CandidateRevision` entities and zero or more `ChangeApplication` entities | Maintain one active revision within the workspace; creating or reselecting a revision must match the expected activation version. Reselection requires confirmation and a recorded reason. Application must match the confirmed active revision and activation version and satisfy target and dependency preconditions. A change can have at most one active application record (writing, applied and not undone, or undergoing undo). Undo checks the current file against its application record and preserves later user edits. |
| `Evaluation`, identified by `evaluationId` | Zero or more `EvaluationRun` entities, each with zero or more `Trial` entities | Hold one immutable `EvaluationPlan`, with at most one active run per plan. Each trial uses the snapshot pinned in the plan and one specified baseline or candidate revision, and a plan may also explicitly reference an earlier completed baseline trial whose conditions match. Completion, interruption, and cancellation retain recorded evidence, and verdicts cite the specific trials that produced the evidence. |
| `Lesson`, identified by `lessonId` | One or more `LessonRevision` entities | Maintain the current revision, with every reusable revision carrying applicability conditions, evidence sources, and invalidation prerequisites. Updating the practice or its applicability creates a new revision; plans pin the revision they use, and later revisions preserve traceability to earlier revisions. |

Aggregates define consistency boundaries so records can be read individually by identity while old revisions, historical runs, and large artifacts load on demand. Check identifies a `CheckRun` by `checkId` and locates findings by `findingId`; a finding ID belongs to one check, and rechecks match the original subject and rule across records as defined in the [rule catalog domain model](2026-12-09-harness-rule-catalog.en.md).

### Entities, value objects, and relationships

| Entity | Identity and owner | Lifecycle or relationship |
|---|---|---|
| `CandidateRevision` | `changeId + revision`, owned by `Change` | Immutable content recording origin, target, diff, write preconditions, and optional parent revision references; multiple evaluation plans can reference it independently. |
| `ChangeApplication` | Owned by `Change`; allocates `receiptId` when creating write intent | Binds one candidate revision and records write intent, before and after fingerprints, and application and undo state. Expose the receipt only after confirming the write; undo uses that receipt to locate the same application. |
| `EvaluationRun` | `evaluationId + runId`, owned by `Evaluation` | One attempt to execute the full plan; owns the trials started for that run and records overall status and verdicts. Retrying the same request returns the original run, whereas an explicit rerun creates a new run. |
| `Trial` | `trialId` within an `EvaluationRun` | One scheduled baseline or candidate execution holding the tested version, execution status, and execution record reference when available. Baseline and candidate runs in a comparison have distinct trial identities. |
| `LessonRevision` | `lessonId + revision`, owned by `Lesson` | Records this revision's practice, applicability, known counterexamples, invalidation prerequisites, primary evidence references, and optional component fingerprints for reuse across later candidates or plans. |

Compare `WorkspaceScope`, `TaskSnapshot`, `EvaluationPlan`, `WritePreconditions`, and `EvidenceRef` by value. The task snapshot fixes inputs and the relative paths and fingerprints of relevant Harness files so isolated copies restore the original layout; the plan fixes the snapshot, trial specifications, acceptance criteria, and lesson revisions; write preconditions specify expected fingerprints or absence of targets and dependencies; and verdicts are value objects held by the run with trial and evidence references.

A candidate revision can enter multiple evaluation plans. A plan holds at least one `TrialSpec`. Each specification describes one scheduled baseline or candidate execution. The `EvaluationPlan` groups scheduled specifications and defines their comparisons. When the task snapshot, host binding, criteria, and lesson revisions match and the original evidence still verifies, the plan may reference an earlier baseline by `evaluationId + runId + trialId` without scheduling a baseline specification. Each new run creates a run record. Each execution creates a distinct trial record that refers to its plan-local specification identity. Filled diamonds show entity ownership and arrows show references.

```mermaid
classDiagram
    direction TB
    Change "1" *-- "1..*" CandidateRevision : owns
    Evaluation "0..*" --> "0..*" CandidateRevision : pins
    Evaluation "0..*" --> "0..*" Trial : reuses baseline
    Evaluation "1" *-- "0..*" EvaluationRun : owns
    EvaluationRun "1" *-- "0..*" Trial : records
    Trial "0..1" --> "0..1" ExecutionRecord : cites
```

### Execution records, evidence, and aggregate handoffs

An `ExecutionRecord` is a read-only evidence record with its own reference that fixes observed scope, source, observed workspace and Harness state, trace and deliverable references, and known gaps. Actual tasks cite user-selected host record excerpts while controlled trials cite their own execution records; host termination reason and partial artifact fingerprints are mandatory for controlled trials and recorded on a best-effort basis with explicit gaps for historical excerpts. Recorded evidence scope stays immutable, with later observations stored in separate records. Source identity follows the [session event fact model](../../implemented/architecture/2026-10-04-event-foundation.en.md).

An `EvidenceRef` locates an event, excerpt, or artifact in an execution record, or identifies a check finding or user-confirmed material. Historical traces can support issue identification, recording a user correction, or candidate creation, whereas evaluation verdicts must cite trials run under the frozen plan. A single historical observation can establish a user requirement or a testable hypothesis, but improvement remains unconfirmed until verified by comparison.

| Evidence value object | Fixed information | Release task example |
|---|---|---|
| `ExecutionScope` | Workspace, source instance and session, event range, known coverage, and gaps. Record historical Harness versions only when backed by evidence from that time. | The selected excerpt covers packaging through delivery; record separately whether the host observed all relevant command results. |
| `Observation` | Observed subject, actual action or outcome, and source reference. A command start and a command completion are two separate facts. | Observe that the packaging command exited with `0`. An absent installation check supports an omission only when the observed range covers the relevant command channel. |
| `UserCorrection` | Expectation explicitly stated by the user, its scope, and a reference to the source statement. | The user says to run installation verification as well, which can establish a release requirement for this workspace. |

| Handoff | References and constraints |
|---|---|
| Actual task execution → change or lesson | Cite observed behavior or a user correction by session and excerpt; multiple candidates or lessons can cite the same observation. |
| Check → change | `checkId + findingId` supports a repair; the change stores that reference and its own write preconditions. |
| Change → evaluation | `changeId + revision` identifies the candidate under test; the baseline uses the task snapshot, and each candidate applies that revision to the same snapshot. |
| Evaluation → change | A verdict cites the candidate revision and actual trial evidence; before application, check the workspace, exact revision, user confirmation, and use-case evidence, while review queries combine candidate, verdicts, and receipt. |
| Check or evaluation → lesson → later task | A lesson revision cites check findings, trial evidence, or user corrections; a later candidate or plan pins the lesson revision and records which practice or criterion it changed. |
| Change → recheck or post-application observation | The receipt identifies the applied revision and file fingerprint; a recheck reads the current workspace and produces a new observation record. |

The application service reads evidence and invokes aggregates following these relationships. Durable write intent enables recovery across workspace file updates and change records, and references are returned only after their records are readable on disk. TypeScript contracts in `protocol/` generate public types, JSON Schema, and validators; the CLI returns byte-bounded summaries and evidence references following the [Check output decision](2026-12-10-check-output-contract.en.md).

### Candidate lifecycle and application

`Change` holds an `ImprovementGoal` value object describing the applicable task, behavior to improve, behavior to preserve, and supporting evidence. Independently evaluated approaches receive distinct `changeId` values and may share a goal: iterating on one candidate creates a new `revision`, whereas combining distinct `Change` candidates creates a new `Change` that cites its parent revisions without overwriting the originals. Changing the target behavior or behavior to preserve creates a new change, and changing how evidence is gathered creates a new evaluation plan for the same candidate.

`CandidateRevision` holds a `WorkspaceEdit` and an improvement hypothesis. The edit records creation or replacement, relative target path, candidate content fingerprint, and `WritePreconditions`; the hypothesis states how the edit is expected to affect target behavior. `ChangeApplication` fixes the user-confirmed candidate revision and observed state before and after the write, review queries the latest verification evidence, application binds the exact revision and adopted verdict, and undo follows the recorded write. The single-file write boundary of `Change` applies generically to any controlled workspace file (Check repairs edit instructions or configs, and Slice 4's four-run flow edits the relevant instruction file), whereas the Skill `propose` entry restricts Slices 1–2 to creating or replacing a single `SKILL.md` file, deferring multi-file resources and scripts to later multi-file candidates.

1. **Create a candidate.** `propose` takes the user's goal, workspace, allowed edit scope, and selected evidence, or a user-supplied edit. It fixes the relative target path, expected original fingerprint (or target absence), candidate content fingerprint, and required dependency preconditions—all of which contribute to the revision hash. Orchestration validates scope and stores the candidate, returning a draft or a reason to keep the current state when evidence is insufficient.
2. **Review and reselect revisions.** `change_review` presents the target, diff, associated evidence, and unmet verification conditions. Editing a candidate against its expected activation version creates a revision. Earlier revisions remain reviewable with their original evidence. Selection can suggest an earlier revision, and a trusted entry switches it after user confirmation.
3. **Confirm and write.** After the user confirms the displayed diff, a trusted entry invokes `change_apply`. Proposal and trial sessions run in isolated directories; under the workspace lock, the write entry verifies the confirmed active revision and activation version, target, and dependencies, persists write intent, performs the file operation, and saves the receipt. File creation requires an absent target and a no-overwrite write, may create needed directories within the verified discovery scope, and records only directories created by that application. Reapplying a completed revision checks the written result and returns the original receipt.
4. **Recover or undo.** After an interrupted write, recover the record from write intent and actual file state or report a conflict, preserving files unchanged whenever the state is uncertain. `change_undo` takes a `receiptId` issued by this system and checks the current target against the new-format application record. Report the specific cause if the receipt is unknown or its record is unsupported, and keep workspace files intact. Restore original content for a replacement or remove the created file and any empty directories created by the application, preserving later user files. Return a conflict if the user edited the target afterward. The workspace lock reuses bundled Node SQLite, and records and write intent use versioned JSON.

#### Reselect a revision and confirm application

`change_review` accepts a `changeId` and can accept a `revision` to show a historical diff. Its result includes the active revision and its `activationVersion`. The activation version increases when a new revision becomes active or an earlier revision is reselected. This distinguishes two activations of the same content revision.

`change_reselect` accepts the `changeId`, expected current `activationVersion`, target `revision`, selection reason, and `requestId`. A trusted entry invokes it after the user confirms the choice. Under the workspace lock, the change entry checks the active version, target ownership in the change and workspace, original verification evidence, and current write preconditions. It switches the active revision, records the reason and evidence references, and returns the new active version and review result. A replay returns the original switch result. Different inputs with the same request identity or an outdated expected active version return a conflict. Undo a workspace write with its receipt. Reselection changes the candidate chosen for possible application.

`change_apply` accepts `changeId`, `revision`, and the reviewed `activationVersion`. A trusted entry submits it after the user confirms the displayed diff. Check the active version and file preconditions before writing. A reselected revision can cite its old verification evidence. Application requires confirmation for this activation. After A → B → A, an apply request from the first activation of A returns a conflict.

### Evaluation planning, execution, and verdicts

| Evaluation model | Owner and responsibility | Release task example |
|---|---|---|
| `TrialSpec` | A plan value object with a plan-local key for one scheduled trial. References frozen task inputs and execution conditions, and specifies the baseline Harness or one exact candidate revision. | A new matched comparison uses two specifications and two isolated copies. When a baseline trial can be reused, the plan pairs the candidate specification with that baseline reference. |
| `Criterion` | A plan value object with a plan-local key specifying the behavior to check, whether it is an improvement target or behavior to preserve, the observation method, and required evidence. | The improvement criterion checks successful installation verification before delivery; the preservation criterion checks that the trial produced a usable installation package. |
| `CriterionResult` | A trial value object binding one criterion to pass, fail, or unconfirmed with evidence references. | A command start without completion leaves the check unconfirmed; a package inherited from the snapshot does not prove a successful build in this trial. |
| `ComparisonVerdict` | A run value object aligning a frozen plan's criterion, candidate trial, and specified baseline while citing exact trials, candidate revision, and evidence. | A confirmed omission in the baseline followed by confirmed verification in the candidate supports improvement; candidate omissions or packaging failures are recorded against their criteria. |

Determine execution completion and acceptance separately. When the baseline already passes an improvement criterion, the run does not reproduce the target issue, so a passing candidate confirms only its own outcome rather than an improvement; a preservation criterion that passes in the baseline and fails in the candidate indicates a regression; when either side lacks evidence, leave the comparison unconfirmed while retaining available single-trial outcomes. Criteria and comparison rules are fixed before execution so historical verdicts retain their original acceptance conditions.

| Step | Design |
|---|---|
| Static checks | `check` scans the current workspace or inspects a candidate revision in an isolated copy, resolving references in target layout and reporting coverage, missing dependencies, and uncertainty. After a configuration repair is applied, `recheck` matches the original subject and rule in the workspace. |
| Freeze the plan | `evaluation_plan` takes the behavior to observe or verify, pins the baseline, candidate revisions, or both, resolves required host capabilities, freezes the task snapshot, host and model, permissions, independent criteria, lesson references, and budget, and reports planned sessions and capability gaps. |
| Verify one candidate | Load the candidate in a fresh isolated session using the target host's native layout, observing discovery, triggering, and deliverables separately; the representative task states the business goal without forcing a manual trigger, confirming load or trigger only with host evidence. |
| Baseline comparison | Prepare independent copies from one task snapshot and run baseline and candidate under identical model, host version, config, and permissions so the Harness change is the sole controlled variable. Multiple candidates share the pinned baseline, later plans may reuse a matching baseline trial, and new composite revisions require their own trials. |
| Run and recover | `evaluation_run` launches and records execution from the frozen plan and `evaluation_status` returns plan, run state, and evidence references; at most one run is active per plan, cancellation and timeouts forward to the host with cleanup, and interrupted runs keep completed evidence. |
| Independent verdicts | TypeScript evaluates deterministic evidence (command completion events, exit status, structured artifacts) while semantic items route to grading roles, reporting target improvements, regressions, and insufficient evidence separately. |
| Observe after application | Identify the applied subject by receipt and current file fingerprint, query the host for available workspace discovery or load observations, and record gaps; candidate copy trial results retain their scope, and post-application task checks run in isolated copies. |

Record plan state separately from execution outcome: a ready plan can start, and a run transitions to completed, failed, canceled, or interrupted. The call contracts below distinguish resume and rerun. A change to frozen conditions (host version, materials, criteria, or tested revision) requires a new plan. Configuration repairs proceed to review with rule evidence, whereas Skill proposals stay drafts when agreed runtime evidence is missing.

#### Evaluation run call contracts

The same structured entry handles these actions. Requests that change run state carry a `requestId`. The application service records requests and inputs by action and target. Resending the same request returns the current status of that run. Different inputs with the same request identity return a conflict. Check state and frozen conditions under the plan lock. Each plan has at most one active run.

| Action | Inputs and start conditions | Output and state change |
|---|---|---|
| `evaluation_run` | `evaluationId` and `requestId`. Start when the plan is ready and has no runs. | Return the new `runId` and status. If the plan already has runs, return the latest run's status. |
| `evaluation_resume` | `evaluationId`, `runId`, and `requestId`. The specified run was interrupted, canceled, or failed for a recoverable reason. Frozen conditions still match and budget remains. | Continue the original `runId`. Return references to reused and pending trials. Valid trials retain their `trialId`. Assign a new `trialId` to each repeated trial and record the previous attempt. |
| `evaluation_rerun` | `evaluationId` and `requestId`. The plan has an ended run and no active run. Frozen conditions still hold and the budget permits this run. | Create a new `runId`. Each specification that requires execution receives a new `trialId`. An external baseline pinned by the plan keeps its original trial reference. |
| `evaluation_status` | `evaluationId`, with an optional `runId`. | Return the plan, the requested run, and evidence references. Without a `runId`, return the latest run or plan state if no run has started. |

Report why a new plan is needed when frozen conditions change. A mismatched run reference or a conflict with an active run returns a conflict and leaves state unchanged.

#### Partial artifacts, recovery, and evidence tiers

Files left behind after a timeout, cancellation, or crash can appear as partial artifacts for diagnosis, but final selections requiring normal completion or mandatory deliverables admit only trials meeting those requirements. An explicit resume continues the original run only when the frozen task snapshot, candidate revisions, host conditions, criteria, and lesson versions all still match: reuse only completed trials with verifiable evidence and artifact fingerprints, retain prior state and cause for missing or damaged trials, and repeat only affected trials under new `trialId` values if budget permits while preserving earlier attempts; recovery records identify reused trials and the basis for reuse.

Slices 1–3 default to one baseline and one candidate per case requiring behavioral comparison, recording session limits, per-session and total deadlines, and material scope before launch. One matched pair supports a verdict only for that task and frozen conditions; when results fluctuate, the baseline fails to reproduce the issue, or a required criterion lacks evidence, retain itemized outcomes and let the user decide whether to extend the budget. Multi-case regression suites, model-upgrade comparisons, and Harness pruning suites extend these primitives in [evaluation Case technical design](2026-12-12-evaluation-cases-design.en.md). Reference answers, expected fingerprints, and grading rules stay isolated in the Evaluation layer away from the Executor.

| Verification question | Evidence and verdict |
|---|---|
| Can the host discover the Skill? | Record static entry checks separately from discovery in a fresh host session; names, paths, and file presence support their respective discovery facts. |
| Does the task use the Skill? | Accept only actual loading or activation evidence from the applicable host; mark unconfirmed when unavailable. |
| Does the task finish and preserve expected behavior? | Check command completion events and actual artifacts from this run, inspecting content when required; keep pre-existing files, command starts, and executor claims as limited-scope evidence. |
| Which open-ended result is more suitable? | When needed, a person or independent agent compares anonymous artifacts against predefined criteria with reasons and sources; required criteria still rely on their own evidence. |

### Multi-host integration

The default use case starts from a plugin or Skill in the current host to check, verify, and improve the Harness that host uses in the current workspace; for example, asking in Codex to turn a release workflow into a Skill produces a candidate in the Codex layout, verifies it in new Codex sessions, and retrieves lessons by workspace and applicability in later tasks.

| Purpose | Where it is bound | Meaning in the use case |
|---|---|---|
| Request entry | Application request | A plugin or Skill supplies the current workspace, working directory, and host; a standalone CLI can specify an explicit host or fall back to the project default. |
| Evidence source | `ExecutionScope` | Prefer user-selected sessions from the current host, or explicitly selected records from another host, retaining original session and event scope. |
| Configuration target | Check scope or change candidate | Interpret the current host's workspace Harness by default, or check each requested configuration format separately and report coverage. |
| Session execution | Agent invocation and `EvaluationPlan` | The same host performs each role by default; the evaluation plan pins the target host via `HostBinding`, shared by baseline and candidate in separate isolated sessions. |

`HostBinding` is a value object fixing the host and version, adapter revision, platform, model, provider and relevant reasoning settings, configuration and effective permissions, and workspace layout mapping (mapping project-relative paths to native host entry points in isolated copies while keeping evidence linked to original files, revisions, and positions). The plan records required observation capabilities, while each `Trial` records its actual session and isolated directory identities. Effective loading scope (`effectiveScope`: `workspace` or `workspace+user`) and digests of any approved read-only user-space files are formally bound into `EvaluationPlan`, `HostBinding`, baseline-reuse and resume verification, and persisted reports: default clean workspace mode (`workspace`) isolates the real `$HOME` so causal comparisons stay clean and personal global files are never sent unexpectedly; when diagnosing shadowing, conflicts, or budget pressure from machine user space, users may explicitly opt into layered mode (`workspace+user`), freezing only the approved read-only user-space files into the disposable temp `$HOME` in native host layout; any drift in `effectiveScope` or mounted user-space file digests rejects reuse or resume and requires a new plan while keeping machine user space read-only.

| Port | Input | Facts or results |
|---|---|---|
| Workspace interpretation | Configuration format, workspace scope, working directory, and selected version | Instructions, Skills, Hooks, workflow entries, references, and coverage gaps; parsers own host syntax and discovery order, and Check rules consume typed facts. |
| Evidence reading | User-selected historical records, read-only host observations, or current trial events | Sourced `Observation` values identifying static discovery, actual loading, task triggering, or command completion, reporting observed absences separately from unobservable events alongside host-reported observed Token usage (marked `unavailable` when unreported). |
| Role suggestions and reviews | Role task, authorized materials, edit scope, and output contract from the application service | Proposal, grading, blind comparison, composition, or suggested lesson plus host-reported Token usage for that role turn; the adapter handles host session protocols, and domain entries validate results and attach usage to each `roleAttempt` as Wombat overhead. |
| Isolated trials | Frozen `TrialSpec` and `HostBinding` | Assemble isolated copies in target host layout and `effectiveScope`, check effective config and permissions, start and stop sessions, and collect artifacts, host-reported Token usage, and `ExecutionRecord` while handling cancellation, timeouts, and cleanup; `Evaluation` aggregates execution usage directly onto `EvaluationTrial` so downstream report layers never estimate counts. |

Qualify adapters separately by version, platform, and capability. The application service derives required capabilities from the use case and each `Criterion` and checks them against qualified coverage and the current environment; a host can add configuration reading, historical evidence, load observation, and isolated execution incrementally. Selection and verification follow three steps:

1. Resolve the workspace, working directory, and target host before checking required capabilities; a standalone CLI without a target can still report static checks for the selected scope, whereas runtime verification requires a resolved target recorded in the ready plan.
2. Recheck `HostBinding` before starting a trial; if a required capability is unavailable or effective configuration has drifted, report the cause and retain the candidate and existing evidence until the user explicitly chooses a new host, model, or permissions to build a new plan.
3. When verifying another host, create an additional plan and evaluate it independently; verdicts for shared instructions or Skills identify the actually tested targets, and host-specific layouts cite their exact revisions.

First complete the full workspace improvement loop from the Codex plugin, then qualify a second host's workspace flow with the same synthetic release task; DSH Bundle read-only checks continue through configuration parsing and rules, with runtime verification qualified separately by available evidence and isolation capabilities.

### Delivery order and companion designs

This proposal starts with a single interface and versioned record format, superseding the trial-specific write design in the [Harness improvement proposal](../product/2026-11-20-harness-improvement.en.md), while product positioning, use-case acceptance, and platform limits stay there and rule coverage stays in the [basic checks proposal](../product/2026-12-09-workspace-harness-checks.en.md). The first five slices deliver the common kernel. Subsequent slices follow their dependencies.

1. **Slice 1: Independent candidates and shared writes.** Deliver multi-revision `Change`, explicit rollback selection, single-file creation and replacement, review, and recoverable undo exercised via Check's repair path.
2. **Slice 2: Skill candidate layout and trigger verification.** Decouple editing from execution to verify `SKILL.md` discovery, triggering, misrouting, artifact-feedback iteration, and trigger-description tuning in native host layouts; see [Skill candidate structure and trigger verification](2026-12-12-skill-candidate-and-trigger-evaluation.en.md) for detailed design and acceptance.
3. **Slice 3: Single-candidate comparison and recovery.** Run baseline and candidate on the synthetic release case to verify missed installation verification improves while packaging survives, alongside partial artifact recording and trial-level resume.
4. **Slice 4: Dual-direction proposals, six-role review, and successive trials.** Deliver baseline, dual-direction independent proposals, and composition across four runs with grading, blind comparison, final selection, rollback, and multi-round exploration; see [multi-role orchestration, review isolation, and lesson feedback](2026-12-12-harness-rsi-orchestration-and-reflection.en.md) for detailed design and acceptance.
5. **Slice 5: Edit-level reflection, lesson feedback, and component reuse.** Deliver edit-level attribution, lesson confirmation and retirement, and component fingerprint reuse verified on held-out non-coding tasks; see [multi-role orchestration, review isolation, and lesson feedback](2026-12-12-harness-rsi-orchestration-and-reflection.en.md) for detailed design and acceptance.

Public action contracts and generated validators live in `protocol/` (`@wombat/protocol`), core implementation lives in `engine/` (`@wombat/engine`), and user entry points are exposed through `wombat system call --json` (and follow-on `wombat agent`) in `cli/` (`@wombat/cli`) and the single main Skill in `plugin/`. Persistent records use versioned JSON formats, rejecting unsupported storage versions with a clear error without deleting user data.

### Implementation and acceptance for slices 6–13

First let users save a real task and run it again safely. Then deliver comparisons across conditions, offline review, and session control. Reuse the candidates, trials, evidence, and receipts from the first five slices. Each slice can be reviewed separately. The table defines integration order and checks across modules. The linked decisions own the detailed behavior.

| Slice and dependencies | Implementation | Evidence required for delivery |
|---|---|---|
| **6 · Per-project workspace**, using existing storage | Implement [`wombatWorkspace(project)`](2026-12-12-wombat-workspace.en.md) in `infra/workspace-files.ts`. Resolve the real path. Under the project lock, validate metadata, create private directories, and write atomically. Check storage locations before creating locks or directories. | Projects with the same name remain separate. Aliases of one project and concurrent initializations resolve to one identity. Reject roots or subdirectory links into the project and damaged metadata. Verify undo with an existing receipt and resume an earlier trial. |
| **7 · Trial scope and usage evidence**, can run alongside 6 | Deliver in two changes. First carry `effectiveScope` and approved file fingerprints from the host ports through plan freezing, isolated setup, baseline matching, and recovery. Then record native counts on `EvaluationTrial` and `roleAttempt` separately. Aggregate by actual session. | Use a conflicting personal instruction to test default isolation and an explicit overlay. Exclude unapproved files and report unsupported host behavior. Replan on scope or fingerprint changes. Count completed sessions once across recovery. Show missing counts as `unavailable` and omit differences when either side lacks data. |
| **8 · Save and maintain Cases**, requires 6 | In Evaluation, first save, list, and retrieve [task and trigger Cases](2026-12-12-evaluation-cases-design.en.md). Then add updates, refresh, archiving, and redacted export. Reuse plan checks for paths and criteria. Handle workspace references and frozen fixtures separately. Raise trigger limits for both requests and results. | Save a completed monthly report task and Skill trigger evaluation. Require the caller to resubmit trigger prompts and check each digest. Accept 24 probes and reject 25. Input changes mark references `stale` while frozen fixtures retain their original bytes. Reject stale revisions on update and prevent export of private material. |
| **9 · Regression suites and recovery**, requires 7 and 8 | Compose existing domain operations in `application/suites.ts`. Start with a budget preview that makes no model calls and a targeted run. Then add model upgrade and Harness pruning comparisons. Freeze Case revisions, inputs, grading conditions, and both configurations. Save progress and child run references after each Case. | Preview session counts, time limits, capability gaps, and skips for 1–3 Cases. Run only after approval. Change only the tested model for upgrades or only the target revision for pruning. List stale Cases separately. After a forced exit, repeat only unfinished Cases or those with invalid evidence. Repeated requests start no duplicate work. Keep completed results when the budget runs out. |
| **10 · Assisted drafting**, requires 8 and can run alongside 9 | Add `drafter` to the isolated role channel. Draft tasks from approved corrections or failure evidence. Draft probes from the target Skill and nearby Skills. Show the material and model service for approval before sending data. Return drafts for selection. | Keep correction text out of executor files. Separate development and holdout probes. Declining transmission makes no model call. Declining to save creates no Case or fixture. Only a separately approved `case_save` stores the draft. |
| **11 · Offline review**, full acceptance requires 9 | Follow the [review report design](2026-12-12-local-review-report.en.md). Connect `report_render` and `wombat view` to a trial and a candidate first. Then add trigger, exploration, and suite results. Engine assembles the redacted view and saves the file. CLI injects `ReportRendererPort`. | Open the single file offline. Show regressions first, filters, keyboard navigation, quote locations, revision diffs, scope, and both usage categories. Test truncation, escaping of unsafe text, fallback without a renderer, and trigger prompt privacy. Copied approval commands identify the exact revision. The page cannot apply edits. |
| **12 · Sessions and approvals**, requires 6 and 9–11 | Follow the [runtime design](2026-12-12-wombat-agent-runtime.en.md). Use a synthetic model to test the session log, action classification, pauses, and approvals first. Then add context compaction, error limits, and continuation of long tasks. Check coverage against the protocol union. Exclude session actions from model calls to the runtime itself. | Restore a pending request in a different process. Refusal, expiry, or changes to parameters or material prevent execution. Repeated approvals or continuation requests cannot repeat a write or trial. Check model input limits, error handling, budget exhaustion, and the report path. An unclassified new action must fail the build. |
| **13 · Both entry points**, requires 12 | Connect local host adapters and `wombat agent step` first. Then add interactive `wombat agent`. After verification, limit the main Skill to collecting inputs, forwarding requests, presenting results, and relaying user decisions. Retain the structured CLI. | Complete the same task through the standalone CLI and the installed plugin. Both must select the same scope, require the same approvals, and resume the same session. Missing host credentials or isolation stop affected steps. Static checks remain available independently. |

### Interfaces that must change together

1. **Planning and recovery.** In slice 7, update `TaskHostBinding`, `baselineKey`, `verifyWorkspace`, and `verifyHost` together. Keep workspace scope as the default. Only files selected by the user can enter an overlay. A path suggested by the model grants no permission. Preserve results in older records without scope evidence. Do not use them as verified overlay baselines.
2. **Hosts and aggregation.** Extend the plain text result of `advise` to include the text and host usage. Validate the text against the existing role contract. Retain observed costs in tokens even for rejected output. Trace one child trial through the individual result, suite, and report. Verify consistent counts and distinguish an observed zero from missing data.
3. **Approval and recovery.** Until the runtime takes over, the main Skill presents the scope, budget, and exact operation and waits for the user. With the runtime, persist the request identity bound to approval before calling the domain operation. Simulate an exit after successful execution but before the session records the result. On restart, check the request identity or receipt first. Stop for review if the outcome is unknown. For a pending action, the report directs users back to the original session for approval to prevent a second submission.

### Integration checks and delivery boundaries

- **Verify one complete workflow first.** For slices 6–9, use a synthetic monthly report to test saving, preview, approval, targeted regression, interruption, and recovery. Include one stale Case and one actual regression. Verify that the summary distinguishes them. Compare a model upgrade and instruction pruning separately on the same ledger. Keep grading conditions fixed and trace each criterion back to its trial. Leave results unconfirmed if the evidence is not comparable.
- **Then verify user decisions.** For slices 10–13, draft from a correction on the same task, inspect the comparison, decline one application, then approve an exact revision. Recheck and undo it by receipt. Use a formatting-only request to check that the Skill stays inactive. Obtain separate approvals for sending material, saving a Case, applying a change, and confirming a lesson. Return only approved, bounded summaries of automatic queries to the model.
- **Keep separate acceptance checks.** Verify [human review and submissions from the current session](2026-12-12-harness-rsi-orchestration-and-reflection.en.md) independently under the role contracts for slices 4–5. Attribute human judgments to their source. They cannot supply missing host events. The current session cannot submit execution, grading, or blind comparison results. Displaying a report or approving an action cannot satisfy either acceptance check.
- **Enable capabilities by slice.** Update the protocol, generated files, implementation, entry tests, and relevant instructions together. Follow the [delivery workflow](../../../development/workflow.en.md) to check success, rejection, and recovery through the assembled CLI. Verify the installed plugin separately. Record synthetic and native host results separately. Declare only verified plugin capabilities. Keep verified structured operations and local records available.

## Alternatives considered

Coupling candidate content, execution stages, and verdicts in a single trial record is simpler to wire up, but prevents candidates from Check, user edits, or Skill proposals from sharing uniform review, write, and undo semantics. Separating `Change`, `Evaluation`, and `Lesson` aggregates lets each use case verify on demand while retaining historical evidence; the tradeoff is that orchestration must check reference and revision consistency during planning, application, and recovery while a shared entry centralizes writes and undo.

## Acceptance criteria

- **Slice 1 · Shared writes and failure recovery:** Exercise Codex and a synthetic release project through `workflow.entry` broken-reference detection, shared review, application, original-subject recheck, and undo, covering post-review target edits and an interrupted write.
- **Slice 1 · Revision boundaries and undo of new files.** Take one change through A → B → A. Verify that reselection retains the original evidence, increases the activation version, and rejects an apply request from the first activation of A. Replay a reselection request and verify one switch. Apply with current approval, then use the receipt issued by this system to undo creation and preserve later user files. An unknown receipt reports the cause and leaves workspace files intact.
- **Slice 3 · Single-candidate comparison and evidence tiers:** Generate a candidate from the user correction requesting installation verification that traces back to the original excerpt while keeping improvement unconfirmed before comparison, then compare baseline and candidate while preserving packaging; use complete command results, start-only events, and a stale snapshot package to distinguish confirmed pass, insufficient evidence, and confirmed regression, while confirming deterministic config repairs complete with rules alone.
- **Slice 3 · Concurrency, interruption, and trial recovery:** Deduplicate concurrent run requests, retain collected evidence on cancellation or interruption, and assign new identities to explicit reruns; simulate a trial writing a file before timing out or crashing to verify partial artifacts and host termination reason are visible, then vary materials, revisions, host conditions, or artifact fingerprints during recovery to verify new-plan vs. single-trial rerun boundaries (reusing valid trials once and retaining prior attempts); verify one revision across two plans and a twice-run plan resolves verdicts to the exact trials while pinned lesson revisions survive later lesson edits.
- **Slice 3 · Trial specifications and run entry points.** Count newly scheduled specifications and check baseline references for a new comparison, a comparison that reuses a baseline, and a candidate-only trial. Interrupt a comparison and resume it explicitly. Verify that it retains the original `runId` and valid `trialId` values, gives repeated trials new `trialId` values, and starts no extra trials on a replay. Rerun explicitly and check for a new `runId` and new trial identities. Replay the rerun request and verify that it creates one run. Cover an active run and changed frozen conditions that prevent starting again.
- **Slice 3 · Context interfaces and execution isolation:** Chain rule repair and Skill improvement through each context's public interfaces, rejecting verdicts from other workspaces or revisions for application and linking post-application rechecks to original findings; run independent baseline and candidate trials from frozen materials verifying Executor isolation from answer keys, the other trial's trace, and proposal verdicts; simulate a discovery-only host, non-reproducing baseline, and regressing candidate to verify conclusions cite accurate evidence and inform review and feedback.
- **Multi-host binding and storage version safety:** Request improvement from the current host's Skill in a dual-host project, verifying candidate, isolated trials, and lessons bind to that host and a discovery-only current host keeps the candidate pending with a gap report; explicitly select a second verification host, verifying separate recording of evidence source, config format, and execution host, preservation of original plan evidence on pre-start drift, and independent verdicts per host; reject unsupported storage versions without deleting user data.

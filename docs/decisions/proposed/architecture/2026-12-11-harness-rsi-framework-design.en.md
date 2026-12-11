# Decision note: Detailed Harness RSI framework design

[中文](2026-12-11-harness-rsi-framework-design.md) | English

Status: proposed

## Problem

The [workspace Harness RSI application architecture](2026-12-09-harness-rsi-application-architecture.en.md) defines the two levels of improvement, module boundaries, Agent responsibilities, and host selection. Checks, Skill creation, and behavior comparisons need shared change semantics and separate evidence and execution records. A finding or a lesson can lead to a candidate, which goes through verification and user review before a workspace write. Evidence from the run can inform later tasks.

## Proposal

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

### Evaluation planning, execution, and verdicts

| Evaluation model | Owner and responsibility | Release task example |
|---|---|---|
| `TrialSpec` | A plan value object that fixes the baseline snapshot or candidate revision, shared task inputs, and execution conditions for a trial. | Create two isolated copies from the same snapshot. Use the original Skill in one and the specified revision in the other. |
| `Criterion` | A plan value object with a plan-local key. Specifies the behavior to check, whether it is an improvement target or behavior to preserve, the observation method, and required evidence. | The improvement criterion checks for successful installation verification before delivery. The preservation criterion checks that the trial produced a usable installation package. |
| `CriterionResult` | A trial value object that binds one criterion to pass, fail, or unconfirmed, with evidence references. | A command start without a result leaves completion unconfirmed. A package inherited from the snapshot does not establish a successful build in this trial. |
| `ComparisonVerdict` | A run value object that aligns baseline and candidate results for the same criterion in the same plan, and cites the exact trials, candidate revision, and evidence. | A confirmed omission in the baseline followed by confirmed successful verification in the candidate supports improvement in this comparison. A candidate omission or packaging failure is recorded against its criterion. |

Determine execution completion and acceptance separately. When the baseline already passes an improvement criterion, the run does not reproduce the target issue; a passing candidate confirms only its own outcome, not an improvement. A preservation criterion that passes in the baseline and fails in the candidate indicates a regression. When either side lacks evidence, leave that comparison unconfirmed and retain the available trial result. Fix criteria and comparison rules before execution so historical verdicts retain their original acceptance conditions.

| Step | Design |
|---|---|
| Static checks | `check` can scan the current workspace or inspect a candidate revision in an isolated copy. Candidate checks resolve references in the target layout and report actual coverage, missing dependencies, and uncertainty. After applying a configuration repair, `recheck` uses the original workspace, subject, and rule correspondence. |
| Freeze the plan | `evaluation_plan` takes the behavior to observe or verify. Fix the baseline, candidate revisions, or both according to the use case. Resolve required host capabilities. Fix the task snapshot, host and model, allowed permissions, independent checks, lesson references, and budget. Present planned sessions and capability gaps so the user can see scope and cost before execution. |
| Verify one candidate | Load the candidate Skill in a fresh isolated session using the target host's real directory layout, observing discovery, triggering, and the deliverable separately. The representative task states the business goal without forcing a manual trigger, preserving normal Skill triggering. Confirm loading or triggering only when the host supplies corresponding evidence. |
| Baseline comparison | Prepare independent copies from one task snapshot. Run the baseline and candidate with the same model, host version, configuration, and permissions. Keep task inputs and acceptance conditions fixed. The Harness change is the controlled variable. The existing four-run trial can explore multiple candidates. When composition produces a new revision, add verification for that revision. |
| Run and recover | `evaluation_run` starts and records an execution from the frozen plan. `evaluation_status` returns the plan, run state, and evidence references. A plan has at most one active execution. Orchestration forwards cancellation and timeouts to the host and cleans up temporary resources. Interrupted runs retain completed evidence. Replan when the host version, material, checks, or tested revision changes. |
| Independent verdicts | TypeScript checks evidence against predefined conditions, such as command completion events, exit status, and actual artifacts. Report target improvements, regressions in behavior to preserve, and insufficient evidence separately. If the baseline does not reproduce the issue, mark improvement for that issue as unconfirmed. Configuration evidence, host observations, and comparison results support their respective conclusions. |
| Observe after application | Use the receipt and current file fingerprint to identify the applied subject. Query the host for available discovery or load observations in the actual workspace and record sources and gaps. Trial results retain the scope of the candidate copy. Post-application task verification runs in an isolated copy. |

Record plan state separately from execution outcome. A ready plan can start a run. A running record can complete, fail, be canceled, or be interrupted. Retrying the same request returns the original run and its current state. An explicit rerun creates a new run record. Orchestration runs a plan when the required capabilities are available. Configuration repairs can proceed to review with the corresponding rule evidence. Skill proposals remain drafts when the agreed runtime evidence is missing.

### Orchestration and lesson feedback

#### Agent invocation contracts

The application service selects a role, resolves authorized input material and evidence references, and receives suggestions or execution results. Aggregates own state. Adapters manage host sessions and collect evidence. The current session can submit a proposal, composition, or suggested lesson. When a separate invocation is needed, default to the current host and fix each session's input scope, task, and output contract. The Executor always uses an isolated session specified by the evaluation plan.

| Agent | When to invoke | Inputs | Outputs and recipient |
|---|---|---|---|
| Proposer | The user wants an approach and the work requires interpreting evidence or designing an edit. When an exact candidate already exists or a rule can determine a repair, the application service can use the corresponding entry directly. | Improvement goal and behavior to preserve, allowed edit scope, original Harness, selected observations and their `EvidenceRef` values, and applicable lesson revisions. | Proposed diff, improvement hypothesis, basis, and gaps. It can also recommend keeping the current state. The application service checks goal and edit scope and derives `WritePreconditions` from the actual files. `Change` accepts the candidate. Planning can use suggested verification methods. |
| Executor | `Evaluation` has a frozen plan and required host capabilities are available. The application service starts one baseline or candidate execution from its `TrialSpec`. | Representative task, frozen inputs, assigned Harness version, and tool permissions and budget for the isolated session. | Task response and actual deliverables. The adapter gathers host observations, artifacts, and known gaps in an `ExecutionRecord`, which the relevant `Trial` references. Evaluation derives each `CriterionResult` from a planned `Criterion` and produces a `ComparisonVerdict` for comparisons. |
| Composer | Multiple candidates have comparative evidence that can inform a choice or composition. A single candidate can proceed directly to review. | Improvement goal, behavior to preserve, baseline, exact candidate revisions and diffs, per-criterion comparison verdicts, and supporting evidence. | A recommendation to retain the baseline, choose an existing revision, or compose a new edit, with supporting evidence for each choice and any unresolved regressions. An existing revision keeps its associated evidence. New content creates a revision in `Change` and goes through verification for that revision. |
| Reflector | The user selects a correction, or verification, adoption, or rejection yields material worth reusing. | Selected user corrections, relevant `ExecutionRecord` evidence, candidate diffs, comparison results, and reasons for adoption or rejection. | A suggested practice, applicability, known counterexamples, and its basis, or an indication that evidence is insufficient. The application service checks scope and basis, then `Lesson` stores a lesson revision. |

The application service limits edit scope for the Proposer and Composer, prepares isolated inputs for each trial, and handles timeouts and cancellation. Each domain assigns the identities of its changes, candidate revisions, runs, or lessons. The application service resolves references in suggestions by evidence type and checks their sources and applicability. If a suggestion fails validation, retain the existing state and report the gap. User confirmation for the exact revision triggers an actual workspace write. The application service checks the acceptance evidence, and the change entry checks the confirmed revision and write preconditions under the workspace lock.

An `ExecutionRecord` derives its facts from host observation and artifact collection. The Proposer, Composer, and Reflector read authorized excerpts. The Executor's self-report can be recorded as a message, but command execution, exit status, and artifact creation each require independent observation. For canceled or interrupted trials, the adapter retains evidence already collected and `Evaluation` records run state and unconfirmed criteria.

#### Orchestration by use case

| User intent | Orchestration |
|---|---|
| Investigate and repair a known configuration issue | Run rules and retrieve evidence. When rules determine a repair, produce a candidate for review, apply it after authorization, and recheck. |
| Turn a correction into a Skill | Read evidence from the selected `ExecutionRecord` and ask the Proposer for a candidate. Check verifies candidate references. The Executor runs the representative task. Keep the candidate as a draft when required host capabilities or evidence are missing. When the user wants to record a convention, the Reflector can use the correction directly. |
| Determine whether an existing change helps | Create an evaluation plan from the existing revision. The Executor runs the baseline and candidate separately. `Evaluation` saves the comparison verdict. The user reviews the same diff and its evidence. |
| Explore ways to improve | When needed, observe the baseline in a separate trial and give the record to the Proposer to help identify the problem. After proposing candidates, freeze a comparison plan and run trials within budget. When several approaches can be compared, the Composer recommends a choice. The user decides whether to apply the verified revision. |

A `LessonRevision` includes applicability, a reusable practice, known counterexamples, and its basis. Distinguish user conventions from comparison observations. A user convention can establish that this workspace requires installation verification before release. A comparison observation can add which behaviors changed after the Skill step was added for this task type. Each retains its own scope.

A `LessonUse` value object in a later candidate or plan binds the exact lesson revision and identifies the proposal practice or acceptance criterion it changed. Filter by workspace, task conditions, and Harness component. Record use when the lesson informs a candidate or plan. Preserve the scope and reasons for failed attempts. Rule suggestions ship after review and fixture acceptance.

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
| Candidate editing and suggestions | Material, permitted files, and expected output that the application service selects for the role | Proposed changes, composition, or lessons. Adapters handle host input, output, and session protocols. Domain entry points validate suggestions. |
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
3. **Single-candidate comparison and feedback.** Run the baseline and candidate on the same release case. Record whether the missed check improves and normal packaging survives, then derive a lesson with provenance. Use a separate task of the same kind to show how that lesson influences the next proposal or acceptance condition.

## Alternatives considered

The current trial can keep the candidate, runs, and acceptance results in one record to reuse the existing flow, but that couples candidates from Check or user edits to the trial lifecycle. Separating candidate revisions, evaluation plans, and run records lets each use case request verification on demand while retaining historical evidence. The tradeoff is that orchestration must check reference and revision consistency during planning, application, and recovery, while a shared entry centralizes writes and undo.

## Acceptance criteria

- Deliver an end-to-end slice with Codex and a synthetic release project. Use `workflow.entry` to locate a broken script reference, then use the shared path to review, apply, recheck the same subject, and undo. Cover a target changed after review and an interrupted write.
- Create or update a release Skill from a selected successful task. Verify discovery, triggering, and the deliverable in a new session. Review and write the candidate through the same change path.
- Run a baseline and candidate for missed installation verification. Compare evidence of installation verification and normal packaging. A later Skill update or trial plan cites the lesson and shows which candidate or check it changed.
- Verify that rules alone can repair and recheck a broken reference. Verify direct comparison of a single candidate and rerun a composition that produces a new revision. Link rule and trial evidence to the checked snapshot and candidate revision.
- Take the same change revision through evaluation, review, and application. After a new revision is issued, evidence remains with the old revision and an application request for that revision returns a conflict. For a new Skill, require the target to be absent before creation and restore that state on undo.
- Submit the same run request concurrently and verify that it starts one evaluation. After cancellation or interruption, retrieve evidence already collected. Verify that a rerun has a separate identity and that snapshot or host drift requires a new plan.
- Simulate a host that provides discovery evidence alone, a baseline that does not reproduce the issue, and a candidate that regresses. Verify that the conclusions reference the correct evidence and inform review and lesson feedback.
- Exercise rule repair and Skill improvement through each context's public interface. Verify that check results and Agent outputs enter through their designated interfaces, that a verdict for a different workspace or revision cannot support application, and that a post-application recheck links the original finding to the new result.
- Put one revision in two evaluation plans and run one plan twice. Verify that both runs own their baseline and candidate trials, and that verdicts resolve to traces or artifacts for the correct trials. Revise a referenced lesson and verify that the original plan can still read the lesson revision it pinned.
- Create a candidate from a task record where the user requested installation verification. Verify that the candidate points to the original excerpt and the improvement remains unconfirmed before comparison. After comparison, the verdict cites new trial evidence and the proposal still resolves to the original correction.
- For the same candidate, provide a complete command result, a start event alone, and an old package in the snapshot in separate fixtures. Verify that the criteria distinguish a confirmed pass from insufficient evidence and report a confirmed packaging failure separately as a regression.
- Use one user convention and one lesson from a comparison to produce a later plan. Verify that both sources can be queried separately and that the use record includes lessons that changed candidate content or a criterion.
- Use controlled outputs for each role to verify invocation timing and recipients. A deterministic repair makes zero Agent calls. An existing single candidate can proceed directly to the Executor. When the Executor claims success and the host lacks command completion evidence, the criterion remains unconfirmed. When composition creates a new revision, verify that existing verdicts remain tied to the original revision. Given a user correction alone, the Reflector can produce a convention that cites its source.
- Request baseline observation before creating a candidate. Verify that only one baseline trial starts and that the proposal can cite its execution record. After creating a candidate, make a comparison plan for the baseline and candidate. The improvement verdict cites results from trials under that plan.
- Request an improvement from the current host's Skill in a project that has configurations for two hosts. Verify that the candidate targets the current host's workspace configuration, trials use isolated sessions in that host, and the lesson returns to the workspace. Simulate a current host with configuration and discovery capabilities alone while another host can run trials. Verify that the candidate remains pending verification and that the gap is reported.
- Explicitly select a second verification host, verifying that the original evidence source, target configuration format, and execution host are recorded separately. Verify that host version drift before startup preserves the original plan's evidence, and that both hosts verify and judge the change independently.

# Decision note: Organize Wombat around three core plugins

[中文](2026-12-13-core-plugins.md) | English

Status: proposed

## Problem

The same monthly report case can support a single check, a model upgrade regression, and automatic improvement. The first two tasks need no proposal. All three require consistent execution conditions and verdicts. If evaluation depends on the improvement loop, even checking a known revision starts exploration. If a case and its runs share a mutable record, editing the case makes earlier results hard to reproduce.

Agents, improvement methods, and evaluation methods must be independently replaceable. If only extensions use plugin registration, each entry point must still connect the core modules and manage dependencies and cleanup separately for the CLI, main Skill, and benchmark runner.

## Proposal

Wombat remains a local modular TypeScript monolith. Workspace, Evaluation and Improvement register as core plugins through Cordis Core. Each task selects the plugins it needs. Core plugins own business rules. Capability plugins provide replaceable implementations. See [Wombat architecture](../../../development/architecture.en.md) for request flows.

### Business dependencies and record ownership

[Rules](2026-12-14-rule-based-improvement.en.md) provides checks, queries and rechecks directly and can also serve as an improvement method. The diagram shows dependencies among core plugins only.

Arrows point from service consumers to providers. Only the dependencies below are allowed.

```text
Improvement → Evaluation → Workspace
Improvement → Workspace
```

| Core plugin | State and decisions it owns | Services it can use |
|---|---|---|
| Workspace | Assets and their scope, including Harness, Revision, Task, Case, Suite, Fixture, and Lesson. Handles revisions, lesson confirmation, writes, and undo. | Uses Agent plugins and Storage without other core plugins. |
| Evaluation | Owns plans, trials, assessments, and comparisons under the [evaluation model](2026-12-13-evaluation-model.en.md). Verifies evidence and manages recovery. | Reads exact versions and authorized materials from Workspace. Single evaluations and regressions can run independently. |
| Improvement | Manage Exploration and its attempts under the [minimal contract](2026-12-14-improvement-contract.en.md). Freeze the goal and Improvement Harness. Check budget, authorization and outcomes. Own recovery, stopping, sealing and recommendations. | Use the injected Improver. Reference Rules findings as needed, register revisions and draft lessons through Workspace and request trials, assessment and comparison through Evaluation. |

### Object identity and references

Identity distinguishes objects. A revision fixes a specific change. A reference locates an exact object or version. Each plugin defines and resolves its own references. File paths, array positions, and service instances cannot serve as persistent identities.

| Object | How to reference it | What happens when it changes |
|---|---|---|
| Evolving assets | Identify a HarnessAsset by source and asset ID. Verify its version with a content or provider fingerprint. Use a stable ID and version or content fingerprint for a Case, Suite, Fixture, or Lesson. | Browsing can show the latest version. Plans and explorations pin the versions they use. Editing a Case leaves a frozen SuiteRun unchanged. |
| Immutable records | Use `changeId` and `revision` together for a complete revision. Each Receipt, CheckResult, frozen Plan, finished Trial, Assessment, Comparison, committed Proposal, and committed Selection has its own reference. | Reassessment creates a new Assessment. The original Comparison still points to the earlier verdict. Two executions retain separate Trials even if their outputs match. |
| Runs in progress | Each evaluation run, SuiteRun, and Exploration has a stable identity. Checkpoints record progress and result references. | Resume retains the identity. Starting a new run assigns a new one. Keep concurrency control versions separate from asset revisions. |

References identify the object type. For example, `CaseRef` specifies a case and version. `RevisionRef` specifies a change and revision. `TrialRef`, `AssessmentRef`, and `ComparisonRef` identify an execution, a verdict, and a comparison respectively. Check workspace ownership on every lookup. A transfer across workspaces requires an explicit source and separate authorization. Report invalid references without substituting the latest version.

Pass references across modules by default. Workspace owns selected real task materials. Rules owns results and findings. Evaluation owns controlled trial traces, deliverables, and verdicts. Improvement owns explorations, attempts and related proposals, selections and reflections. Each provides authorized read-only access through public services. References grant no permissions. Use snapshots for reproduction and [execution records and evidence](2026-12-11-harness-rsi-framework-design.en.md) to check claims.

### Core services and the optional Rules operations

Improvement uses EvaluationClient to request a trial, verification or comparison. EvaluationOptions lists the conditions that the caller can supply. Evaluation binds execution, review and storage internally. A new evaluation capability therefore grants no additional access to Improvement.

Each core plugin exposes one public service grouped by responsibility. Consumers receive only the ports they need. The operation names below describe internal collaboration. Protocol contracts define public commands and fields.

| Service | Groups and main operations | Exchange |
|---|---|---|
| Workspace | `tasks` resolve / read, `assets` resolve / snapshot, save and maintain cases, suites, and fixtures. `changes` propose / review / reselect / apply / undo. `lessons` query / propose / confirm. | Returns real task and source references, asset versions, snapshots, revision references, receipts, or lesson versions. Registration checks the starting version, diff, dependencies, and edit scope. |
| Rules | `rules` check / read / recheck. | Return CheckResultRef and FindingRef. Verify the target, scope, rules and facts. Checks require no method selection. |
| Evaluation | `plans` create. `runs` run / resume / rerun / cancel / status. `assessments` assess / reassess / compare. `evidence` read / verify. | Takes the exact task, versions under test, and evaluation requirements. Returns references to plans, runs, trials, assessments, and comparisons, plus evidence gaps. Direct blind comparisons can reference trials. |
| Improvement | `explorations` start / resume / stop / status. `proposals` submit. `selections` read. `reflection` reflect. | Accept proposals from the current session or an approved source. Report progress and candidates. Include delivery selection and verified recommendation evidence when applicable. Draft lessons after sealing. Callers cannot designate a winner or rewrite verdicts. |

### How evidence reaches Workspace

Before it reuses a Lesson, Workspace lists the trials, holdout comparisons and reflections that the revision cites. Evaluation verifies trials and comparisons. Improvement verifies reflections. The entry combines the results in LessonEvidence. Workspace reads the revision again and checks its references and archived edit. A changed reference or busy store stops the operation. A transient read failure must not invalidate the Lesson.

Only the source plugin can verify its records. External callers submit object references and operation parameters. The trusted application entry obtains verification from the source service and passes it to the consumer in process, bound to the workspace, exact object and version, evidence scope, and current operation. Reject success flags from external JSON, model output, and cached results as proof. Resolve and verify again across requests. This boundary guards against fabricated input and misuse. It cannot isolate malicious code in the same process.

Workspace checks the handoff against the actual target, version, and authorization during the operation. It never reads higher-level storage or calls higher-level services. If required evidence cannot be verified, report the gap and block the affected operation.

- **Save a case.** Workspace obtains selected real task materials, or the entry asks Evaluation to verify a completed trial and supply the authorized snapshot and provenance. Save a separate [Case](2026-12-12-evaluation-cases-design.en.md) after user approval. Keep the source record read-only.
- **Adopt a revision.** The entry checks the candidate revision and evidence. For a delivery choice, it reads the Selection sealed by Improvement. It asks Evaluation to verify the exact Assessment or Comparison as needed. After reassessment, a trial ID alone cannot identify the reviewed verdict. Workspace presents the cumulative diff under the [revision rules](2026-12-13-harness-assets.en.md). After approval, the entry rechecks the evidence. Under lock, Workspace verifies versions, targets, and dependencies before writing and issuing a receipt. A static issue with one deterministic fix can use the corresponding evidence from Rules directly.
- **Confirm and reuse lessons.** Improvement drafts a lesson from sealed results. Workspace registers the draft and accepts user confirmation. For a later exploration, Improvement retrieves applicable lessons, asks Evaluation to verify supporting evidence as needed, and supplies the results to Workspace. Reject reuse when evidence is insufficient.

### User approval and operation scope

Approval records a user decision for a specific operation. Store its ID, workspace, operation, subject reference, digest of reviewed content and scope, and approval time. The CLI, main Skill, and automation share verification rules. A trusted entry displays the actual scope and records the user’s decision. Automation may use only authorized scope. Runtime passes restricted authority. Business modules check approval through injected ports and verify current preconditions. User consent cannot establish evidence, and passing evaluation grants no write permission.

| Operation | Scope of approval |
|---|---|
| Read and analyze | Static checks, status queries, reading authorized evidence, and local drafts without model calls can proceed within scope. Confirm additional private material access. Local read access grants no permission to send content to a model service. |
| Evaluate and explore | Bind the plan or exploration, goal and cases, input and derived material scope, roles, Agents and model services, tools, permissions, isolation, and budget. One approval can cover proposals, composition, trials, review, retries, and allocation within scope. Include reflection explicitly if authorized. |
| Persist assets and export | Require approval for saving, changing assets, confirming lessons, or exporting. Verify asset content versions. Also verify selected material and destination for export. |
| Apply and undo | Exploration approval always excludes real writes. Bind separate apply approval to targets, exact revision, activation version, cumulative diff, write scope, and required evidence references. Undo requires separate approval bound to the original receipt and actual affected scope. |

Recheck on continuation or resume and proceed if approval remains valid. Pause the affected operation for new approval before expanding materials, switching to an unapproved model service, adding tools or permissions, changing the goal or verification scope, or exceeding budget. Changed frozen conditions require a new plan or exploration. Bind single-use write approval to the operation ID. A replay resumes that operation or retrieves its receipt. It cannot authorize another write.

The design draws on pause and resume in the OpenAI Agents SDK and independent review conditions in GitHub Actions. See the [decision references](../../REFERENCES.md).

### Persistent runs and checkpoints

EvaluationRun and SuiteRun in Evaluation and Exploration in Improvement each embed RunState. It holds a stable ID, optional parent reference, status and reason, budget and usage, state version, and creation and update times. Attempts, trials, assessments, and selections keep their own records. Workspace uses write intents and receipts for apply and undo. No global run manager is required.

| Status | Meaning and permitted actions |
|---|---|
| `running` | The current worker holds the [run lease](2026-12-13-workspace-storage.en.md) and may advance the run. |
| `paused` | Progress is resumable. Reasons include waiting for approval, review, or a proposal (`awaiting_approval`, `awaiting_review`, `awaiting_proposal`), interruption (`interrupted`), cancellation (`cancelled`), and yielding a time slice (`yielded`). |
| `completed` | The run ended. Reasons include `goal_reached`, `budget_exhausted`, `stopped`, and `no_progress`. A run can finish normally even when tasks fail or the original version wins. |
| `failed` | Recovery is impossible, for example when a required input snapshot is corrupt (`invalid_snapshot`). Preserve evidence and the reason. |

Pause yields at a safe checkpoint. Cancel immediately blocks new dispatch, cancels work in flight, preserves finished work, and pauses until explicit resumption. Stop ends the run and delivers available results. Only a paused run can resume in place. A parent dispatch stop also applies to its children. Cancellation propagates downward. The parent decides whether siblings continue when one branch fails or is cancelled. Referencing an existing trial creates no parent relationship.

Each module’s committed business state and references form its checkpoint. Parallel branches commit results individually. The parent records child references, stage progress, and settlements. On recovery, check each child first. Retrieve completed results, report ongoing progress, resume paused work within authorization, and start work only when confirmed undispatched. The parent handles terminal failure. Children report results, usage, and gaps without calling back into the parent or changing its state.

### Allocate budget on demand

An independent evaluation, suite, or exploration owns its root Budget. It limits model sessions with `maxSessions` and cumulative active time with `timeoutMs`. Harness² uses `steps` to limit complete improvement steps. The concurrency limit `maxConcurrency` controls only simultaneous work. [Runtime](2026-12-13-cordis-host-plugins.en.md) enforces timing and cancellation.

1. **Reserve.** The parent atomically reserves slots by stage from `available = maxSessions - spent - reserved`. Child allocations remain committed at the parent. A child can spend only its allowance. It reports a shortfall to the parent, which can allocate free slots or end the branch. Resuming a child retains the original parent authorization.
2. **Use.** Usage distinguishes spent and reserved slots. Each independent model session actually started converts one reservation into a spent slot, including model retries. Tool turns within an Agent session add no slots. Deterministic checks, record reads, reused results, human input, and direct submissions from the current session start no new model sessions. Report observed token counts separately and leave missing counts unknown.
3. **Settle.** For each allocation ID, the parent converts only the increase in cumulative child usage from reserved to spent. Release unused slots once further dispatch is ruled out. Count child usage only once. A started session counts even after cancellation. If dispatch is uncertain, hold the slot and check Agent evidence. Report unresolved gaps without automatically retrying or releasing the slot.

The design draws on LangGraph’s preservation of parallel results, Temporal’s idempotent operations, and Pydantic AI’s parent and child usage accounting. See the [decision references](../../REFERENCES.md). Local runs use public services and persistent records.

### Commit and retry

For a cross-module operation with a persistent result, the caller first saves an operation ID (`operationId`) and input fingerprint. The owner checks the ID within the workspace and operation. The same ID and input return existing progress or results. Different input for the same ID causes a conflict. Only return a final reference after the owner commits the result. The caller saves the reference before advancing its checkpoint.

If the owner committed before the caller saved the reference, resume by querying the original operation ID or replaying the same request. If the outcome is uncertain, preserve the gap and verify what happened before dispatching more work or writing again.

Workspace grants write access to real targets only for authorized writes. Proposals can register revisions. Trials run only in isolated copies. Under the [separation of exploration and final verification](2026-12-14-exploration-and-final-verification.en.md), selection seals the delivery and its revision. Application and undo check user approval, exact versions, file preconditions or receipts separately.

### Plugin registration and source dependencies

Runtime is the composition root. It validates configuration, resolves capability and model bindings, scopes requests, and manages subprocesses, timeouts, cancellation, progress, and cleanup. Cordis provides plugin registration, dependency injection, and lifecycle management. Runtime neither ranks candidates nor implements a general Agent loop.

Each core plugin keeps domain rules in `domain/`, use cases in `services/`, and the narrow interfaces its consumers need in `ports/`. The public entry is `index.ts`. Each `plugin.ts` declares dependencies and registers services. Only Runtime composition code and plugin registration entries may import Cordis. Business code uses injected public services and ports. Imports of another plugin's implementation, direct access to its storage, global service lookup, and event callbacks that bypass dependency rules are forbidden.

The [plugin responsibilities decision](2026-12-13-plugin-responsibilities.en.md) defines which capabilities register independently and how each operation selects them. For example, one Agent plugin can provide configuration interpretation, trace access and sessions. Each consumer gets only the ports it needs. Providers depend on port contracts and cannot require a live instance of their consumer. The composition root knows the implementations selected for a request and checks dependencies before dispatch.

### Scope of supersession

This decision replaces the top-level module split and dependency graph in [state ownership and module boundaries](2026-12-13-module-boundaries.en.md). The three core plugins and their internal services retain single-writer ownership, authorization boundaries, recovery, and conflict protection. Earlier directory assignments provide historical context.

The [Harness² loop](2026-12-13-harness-improvement-loop.en.md) defines strategies, selection and budget requirements for that method. [Cordis and Agent plugins](2026-12-13-cordis-host-plugins.en.md) still defines composition checks, behavior revisions, and bounded cleanup. These rules now cover core plugins too. The [main Skill and CLI](2026-12-13-host-operations.en.md) share operation contracts and approval procedures. Services can be released when a request ends. Durable runs resume from their own checkpoints.

## Alternatives considered

- **General Agent core with an improvement plugin.** Independent verification and benchmarks would have to adapt to the generic session lifecycle. Keeping Harness improvement central lets callers use domain services directly.
- **Evaluation inside the improvement loop.** The first round needs fewer calls, but independent verification and regression would need separate paths that could diverge on verdicts.
- **Only peripheral capabilities as plugins.** This avoids registering core plugins but requires separate management of core assembly order and resource lifetimes. Uniform registration adds dependency declarations, cold start costs, and packaging checks. Business rules remain testable outside the container.
- **Shared object base class and global repository.** Generic queries reduce the number of interfaces but obscure the difference between trials and verdicts and broaden access across modules. Plugin-specific references and public services require explicit version and provenance checks at each handoff.

## Acceptance criteria

1. Load Workspace alone to resolve assets. Add Rules to report findings on a static-only Agent. Requests with missing execution capabilities stop before any model call and never switch Agents.
2. With Workspace and Evaluation, complete a single evaluation, a model comparison, and suite recovery without Improvement or a conversational Agent. After a Case edit, an earlier SuiteRun still resolves the original version.
3. Load all three core plugins. Direct evaluation, suites, and improvement return consistent verdicts for the same frozen conditions and evidence. Changing strategies preserves required checks. Benchmark judge results remain hidden from proposers.
4. Boundary checks reject reverse core dependencies, imports of other plugin implementations, and Cordis imports in business code. Test all three core services with substitute ports and no Cordis, then use real registration to check missing, duplicate, and cyclic dependencies.
5. Resume interrupted grading, selection and final verification without repeating execution, charges or selection. Preserve edits made after approval during application and undo. Cancelling one request leaves concurrent requests unaffected.
6. Assess one trial twice. Verify that historical comparisons, reviews, and lessons resolve their exact supporting records. Reject reuse for missing references, version mismatches, or unauthorized transfers across workspaces. Never substitute the latest result.
7. Save a case, adopt a revision, and confirm a lesson through public services. Prevent Workspace from reading evaluation storage. A trial ID alone or a fabricated pass cannot satisfy a write that requires an independent verdict.
8. Interrupt after the owner commits a revision, trial, or lesson draft but before the caller saves the reference. Resume returns the original reference without duplicate records or execution. Reusing the operation ID with different input causes a conflict.
9. Complete one branch and interrupt another. Exit after the child commits but before the parent records the reference. Resume only missing steps. Repeated result retrieval must settle usage once. Cancelling one branch leaves its sibling unaffected. Stopping the parent prevents further child dispatch.
10. Exercise waiting, yielding, cancellation, unrecoverable failure, and deliberate termination. Only paused runs can resume. If all tasks fail but evaluation finishes normally, preserve both the failed verdicts and the `completed` run status.
11. Through the CLI, main Skill, and automation, try fabricated approvals and verdicts, substituted evidence versions, and unauthorized reads. Reject them through every entry. One approval covers retries and cross-process recovery within scope. Pause on expanded materials or a switch to an unapproved model service.
12. Verify that an approved exploration still needs separate approval to write. Changing the target or activation version after review blocks the write. Replaying the same completed request retrieves the original receipt. A new write or undo cannot reuse the approval.

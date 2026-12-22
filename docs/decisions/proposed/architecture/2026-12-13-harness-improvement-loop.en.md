# Decision note: Propose, Probe and Compose in Harness²

[中文](2026-12-13-harness-improvement-loop.md) | English

Status: proposed

## Problem

A report can list every source and still use the wrong formula. Grading each trial and ranking every revision makes the Composer process the same material again. Several passing grades may leave the better report unclear. We need separate decisions about where to continue, what to deliver and which change to retain in the workspace.

## Proposal

Under the [improvement method contract](2026-12-14-improvement-contract.en.md), the built-in Harness² Improver coordinates Propose, Probe and Compose. The [loop design change](2026-12-14-propose-probe-compose.en.md) removes the generic node abstraction. Under the [separation of exploration and independent evaluation](2026-12-14-exploration-and-final-verification.en.md), Full uses composition to determine the next starting point. It selects once at the end and returns the selected files.

This decision supersedes fixed scheduling and mandatory reviews of each candidate in [framework Slice 4](2026-12-11-harness-rsi-framework-design.en.md) and the [orchestration design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md). Keep role isolation, optional grading, human review, revision reselection and lesson confirmation. All callers share the [CLI operation contract](2026-12-13-host-operations.en.md).

Harness² proposals can consult [built-in repair operators](2026-12-21-repair-operators.en.md). Record the chosen change and evidence. Trace retained edits through composition.

### Three modes and where they stop

For the same monthly report, a user may want to revise one instruction, try it on this month’s data or choose a report to deliver. One Harness² Improver stops at the requested outcome. Wombat defines the three modes. The sequential and parallel strategies from [Harness²](../../REFERENCES.md) apply within Full.

One change can involve a single instruction or both a Skill and its script. Requiring Full for multiple files would add a second proposal direction, composition and extra trials. All modes share the rules for scope selection and the joint proposal contract. The mode determines exploration depth and the result.

| Mode | Starting point and operations | Result for the user | New sessions |
|---|---|---|---|
| Suggest | Use authorized materials to propose a change in one direction. No Case, baseline or execution session is required | Candidate revision, evidence, expected effect and a way to check it. Mark behavior as unverified | 0 for a proposal from the current conversation, 1 for an isolated proposer |
| Quick | Obtain a comparable baseline, propose a change in one direction and probe the candidate once | Revision, execution facts for both sides, deterministic checks, differences and gaps. Leave quality claims unconfirmed if evidence is insufficient | 2 with a reused baseline, 3 with a new baseline |
| Full | Obtain K independent baselines. Run both proposal directions, candidate probes, composition and composition trials in full steps | Select only from composition trials. Return sealed references to the delivery and its origin. Record why delivery failed if none qualifies | At K = 1, 6 with a reused baseline, 7 with a new baseline |

Quick and Full counts assume fresh proposals, isolated roles and no retries. Charge only new sessions when reusing verified work or assigning an authorized role to the current conversation. Count model reviews, reflection and external grading separately. Quick uses deterministic checks by default. Plan content grading or blind comparison separately and show their costs. A required check cannot pass if omitted. With a reusable baseline and complete revision, Quick needs only one new candidate trial. Count subagents started inside a task separately.

The plan shows the mode, stopping point, expected result and estimated new sessions. All modes share the proposal contract, built-in domain prompts, revision registration and evidence. Suggest and Quick choose one direction based on the goal and fix it before dispatch. INV addresses how the Agent works, such as repeated reads. DOM addresses domain practice, such as distinguishing zeros from missing values. Report insufficient evidence without creating an empty revision. Neither mode composes, seals a Selection or counts as a full step. Budget pressure cannot silently change the mode. All modes require separate approval for workspace writes.

### Architecture principles and layers

Pi separates model access, the Agent runtime, and the interactive interface. Wombat follows this separation, keeps its core small and uses Cordis to assemble plugins. Harness² provides the theoretical basis for improvement, guiding how to form hypotheses, test them in trials, compose effective changes, select deliverables and learn from evidence. See the [decision references](../../REFERENCES.md). The [Wombat architecture](../../../development/architecture.en.md) defines the code, objects, interfaces and dependency direction.

Wombat follows the Harness² attempt ledger. It distinguishes parent revisions from material used only for guidance. A composition can have several parents. Wombat records proposals and results separately and distinguishes targeted verification from full verification. Workspace selection also protects verified behavior and allows keeping the original when evidence falls short.

| Layer | Responsibilities | Boundary |
|---|---|---|
| Entry points and sessions | Callers submit goals and stop requests through the CLI. It displays progress and candidate diffs and follows the scope checks for [noninteractive execution](2026-12-18-noninteractive-execution.en.md). | All use the same application entry point. Subscribing to progress again cannot replay a trial. |
| Improvement | Create the Exploration, provide context, authorize dispatch, settle usage and seal the selection | Control access. Request execution, verification and comparison from Evaluation |
| Harness² Improver | Organize proposals, trials and composition. Suggest a selection and explain when to stop | Use restricted operations in the exploration context. No direct writes |
| Agent, Scorer | Provide native sessions and scoring | Evaluation manages trials and comparisons. Access and budget limits apply to role sessions |
| Evaluation and Workspace | Evaluation verifies evidence and determines comparability. Workspace manages revisions, lessons, and authorized writes. | Services exchange stable references under the [core plugin decision](2026-12-13-core-plugins.en.md). Evaluation runs independently of Improvement. |

Following Pi’s `prepareRequest` and `finishTurn`, build a role view from verified records before each call. Commit the result reference, checkpoint progress and settle usage afterwards. Keep complete evidence locally under the approved permissions. Use the same path for initial runs and recovery. On cancellation or a run failure, save the facts and stop dispatch.

### How plugins orchestrate an improvement

[Cordis](2026-12-13-cordis-host-plugins.en.md) assembles the Harness² method and its dependencies, replacing manual assembly. The following steps, batches, roles and selection rules apply only to this method. Proposer, Composer and Reflector are internal modules. Each has its own contract and view. They require no separate plugin registration.

Freeze Improvement Harness references and bindings at startup. Report missing capabilities, duplicate single-provider bindings or dependency cycles before model calls. Harness² uses the following roles as needed.

| Capability | Reads | Returns |
|---|---|---|
| Selector | Task, permitted sources and anonymous composition outputs | One selected label and verifiable reasons |
| Proposer | Authorized task, direction, origin, evidence and lessons | A testable Proposal or a reason why no change is viable. |
| Composer | Common origin, committed candidate diffs, trial evidence and history | One composition decision with its sources and rationale. |
| Reflector | Authorized attempts, reasons, and evidence after the final selection is sealed | Draft lessons for confirmation. This capability is optional. |

Harness² schedules batches and chooses origins. Improvement checks scope and budget before dispatch. Probe requests trials through restricted operations. Only Full uses the Selector to request a blind comparison from a Scorer through Evaluation. For multiple eligible outputs, the method returns a proposed label and comparison evidence. For a sole output, it references the trial directly. Improvement verifies the proposal and seals the Selection.

Model calls use controlled ports. Built-in plugins are trusted code. An in-process contract cannot isolate arbitrary third-party code. Release resources on completion or interruption. Verify the original assembly fingerprint on resume and start a separate exploration if the assembly changes. Progress events serve only display and reporting.

### Domain prompts and role assembly

The Harness² Improver keeps role templates in `roles/` and domain prompts in `domains/` under `plugins/improvers/harness2/src/prompts/`. The method assembles them by role and stage. Improvement manages [frozen role assets](2026-12-13-harness-assets.en.md) and permissions. Other Improvers need no support for these fields. Users specify goals and constraints through `goal` and `preserve`. This requires no goal taxonomy or separate layer of improvement guidance.

Through the Improver interface, Harness² supplies Improvement with scope suggestions, exploration directions, proposal, composition and reflection requirements and matching response checks. Generate one professional contract per role and input for independent calls or [host handoffs](2026-12-22-host-native.en.md). The host may delegate separate directions to authorized subagents and return their respective sources and evidence. The method checks replies. Improvement verifies eligibility and records attempts. A composed revision still requires independent verification.

Domain prompts contain data only. Use `work` to describe the job. Use `domainWord` and `deliverableWord` to name the field and its output. Each role gets the work description and applicable `domainGuidance`. Use the names where the template needs them.

| Role and stage | Additional domain content | Purpose |
|---|---|---|
| Proposer INV | `invLevers`, `yardstick` | Check the sequence, tool use and completion checks against good practice |
| Proposer DOM | `domLevers`, `yardstick` | Check professional rules, sources and delivery requirements |
| Composer | Aggregate uses `yardstick`. Compose Round in a multistep sequential run uses only the shared content | Explain decisions with committed trial traces |
| Selector | `selectionLead`, `selectionChecks`, `selectionConformance` | Specify priorities, domain checks and how to examine formal compliance |
| Reflector | Shared content only | Use evidence after selection to state when a lesson applies |

For an office task, INV can suggest reopening the workbook. DOM can distinguish zero from a missing value. Each proposal must cite specific evidence. Claims about execution require a trace event. Exclude task answers, hidden criteria, grading weights and permission instructions from domain prompts. The upstream WorkBuddy `adapt` template allows verified mappings in the Harness. Wombat follows the transfer principle in `tts` and keeps mappings derived from this task in the evidence. The method fixes the prompt family. Callers cannot switch `promptPack`.

#### Initial built-in domains

Use [Harness² BenchPrompts and the WorkBuddy adapter](../../REFERENCES.md) at `6868817` as the reference. Upstream provides **three domain bases and 15 short passages of category guidance**. Each task uses one base and at most one additional passage. Wombat adds `general` as the default.

| Built-in domain | Focus of the base prompts | Optional categories (one passage each) |
|---|---|---|
| `code` | Reproduce the behavior, locate the implementation, preserve interfaces and error contracts, run relevant tests and inspect the diff | `developer`, `algo`, `pm`, `ops`, `qa` |
| `web` | Check build, loading, actual rendering, interactive states, assets and accessibility. During selection, `selectionLead` prioritizes working behavior. Inspect rendered evidence first when available | `data-visualization`, `page-interaction`, `analytical-report`, `page-implementation`, `visual-design`, `document-conversion`, `code-testing` |
| `office` | Check authoritative sources, file and network restrictions, transformations, formulas and structure. Reopen files to verify them | `doc-ops`, `automation-workdir`, `data-file-ops` |

Use `general` when no domain is specified. Reject an unknown explicit domain before any model call. Follow the upstream `workbuddy_prompts` rules within the selected domain. Check for an exact category match first, then normalize case and separators. Append the single matching entry to `domainGuidance`. If the category is absent or has no match, use only the domain base. For example, `doc-ops` in `office` asks for the source location of each extracted field.

Outside the product, the WorkBuddy adapter selects a built-in domain and category from public task attributes. It passes only their identifiers. The plugin reads no benchmark data, grading materials or external prompt files. All built-in domains remain available to ordinary workspaces without the adapter.

Apply the same role view rules to the current conversation and isolated sessions. The executing Agent gets only the frozen task and specified Execution Harness. For selection, the method converts only public guidance into checks. Evaluation verifies anonymity before it passes them to the Scorer. Exclude task source identifiers, proposals, traces, role identities and external grades. Guidance cannot change user requirements, frozen mandatory checks, eligibility or independent grading rules.

### Exploration and related records

| Object | Question | Records and relationships |
|---|---|---|
| Exploration | How far has the run progressed? | Link attempts under the [minimal contract](2026-12-14-improvement-contract.en.md). Harness² checkpoints record step number, batch, branches and selection pool |
| Attempt | What did the method try? | Link one proposal or composition decision, its revision and verification evidence. Retain reasons even if no revision results |
| Proposal | Why try this change and how can we test it? | Records the source, starting version, supporting evidence, hypothesis, intended edits, expected effect, and verification method. Links to the exact revision once Workspace validates and registers it. |
| Selection | Which result should the user receive? | Record the pool, exclusions, blind comparison reference, selected trial, its revision and the reason. Seal once at the end of exploration. Record gaps on failure. |

An exploration fixes its goal, mode and any baseline. Composition advances the starting revision. The selected trial identifies the revision that produced the deliverable. Start a new exploration if the goal, scope or criteria change.

At K of 1, a complete exploration has three attempts and four trials. Run the baseline once. Each direction contributes one candidate attempt with its own trial. The composition decision starts another attempt with a fresh trial even when adopting a candidate unchanged. Blind comparison and reflection add no improvement attempts.

Link each composition decision to its Attempt. Each Probe references an [exact revision](2026-12-13-harness-assets.en.md). Use the operation ID to retrieve [trials and evidence](2026-12-13-evaluation-model.en.md) from Evaluation. A version can run again. Batches schedule parallel work. Steps track composition experiments.

### How a Full step advances

```text
Propose (INV) → Probe ─┐
                       ├→ Compose → Probe → Checkpoint
Propose (DOM) → Probe ─┘
```

| Domain operation | Inputs and responsibilities | Result and condition for progress |
|---|---|---|
| Propose | Generate invariant and domain changes in parallel from the same origin and committed history. Hide peer drafts. | Each Proposal supplies a hypothesis, evidence, diff and verification method. Workspace checks scope and registers the candidate revision. |
| Probe | Give Evaluation an exact revision, frozen plan and budget allocation. Use the native Agent layout in a clean copy. Fix the task, inputs, executing Agent, model, effort, speed, tools and permissions. | Return a Trial reference, execution facts, loading evidence, trace and output references, deterministic checks and gaps. Probes of candidates and compositions use the same operation without waiting for model grades. |
| Compose | Once the batch has returned its trial records, the Composer checks diffs from the origin, traces, outputs and history. Explain the tradeoffs for each edit. | Return `merge`, `adopt` or `keep`. Call Probe again on the revision verified by Workspace. The step ends only after committing the composition trial and history. |

A step follows `Propose → Probe → Compose → Probe`. The first Probe stage provides evidence for composition. The second shows what the composition actually produces. Sequential exploration continues or ends at the checkpoint. If the decision is committed but its trial is pending, resume that trial alone. Record why a composition cannot run. Never substitute a probe candidate.

### What Proposers and Composers can put in the Harness

Both roles can inspect the full authorized materials, traces and deliverables. Keep explicit user constraints, verified stable workspace conventions and repeatable procedures in the Harness. Keep values, mappings, causes and conclusions derived from the current inputs in the evidence, hypothesis or composition rationale. For example, a monthly report procedure can require recalculating totals and listing unmatched entries. The executor derives the amounts and unmatched entries from the current ledger.

Would the instruction still hold if valid new inputs changed the answer while the workspace layout and user requirements stayed fixed? Each new proposal uses its counterexample to explain what should change or when the rule stops applying. A Composer checks inherited and new wording during a merge and inspects the entire candidate before adoption. Role prompts guide this judgment. Transfer still requires an independent holdout task.

### Shared components and edit scope

Suggest, Quick and Full can propose changes to one or more files across eight Harness components. The system prompt, guardrails, memory and tool guidance can share one standing instruction file. The target Agent layout identifies subagents, Skills, scripts and Hooks. Components describe the roles of files. One file can serve several roles. Workspace still uses asset types to manage sources and dependencies.

Use the [operation contract](2026-12-13-host-operations.en.md) to set the edit scope. With an explicit scope, consider only the listed project-relative paths for edits. For automatic discovery, Workspace reads the target Agent layout and lists assets and dependencies within the discovery scope. Harness² uses the goal, authorized task materials and findings to suggest a minimal set of paths. Explain each proposed edit or addition. Discovery starts no model, runs no script and triggers no Hook. If evidence is insufficient or ambiguous, show gaps or alternatives and ask the caller to specify the scope.

After the caller selects the scope, Improvement freezes canonical paths, existing versions or expected absences, and read-only dependencies with their fingerprints before dispatch. Any mode can edit a companion file alone. A Case entry, dependency or discovery result grants no edit permission. Report missing required files. Expansion requires a new plan. Resuming or changing modes cannot add newly discovered paths automatically.

One joint proposal produces one revision and one cumulative diff. Proposals and compositions inherit unchanged files. The Case or target Agent layout determines the primary entry independently of path order. Use `content` for changes to the entry and `files` for the paths and full text of changed companions. Omit the entry text when only companions change. Workspace checks scope, format and dependencies for each file. Reject the entire proposal if any check fails. Apply and undo each require an explicit operation on the whole revision. Harness² adds missing Skill triggers only to editable standing instructions. The 8,000 character limit includes the triggers. In Full, the Composer reads cumulative changes and trial evidence for each parent.

Suggest marks behavior as unverified. In Quick and Full, Evaluation freezes the same paths for the baseline and candidate, including expected absences. Record permission to edit, support for staging and actual use separately. Instruction loading, Skill invocation, script execution and task outcomes each need their own evidence. File presence or task success cannot prove that every component took effect.

Quick and Full both verify changed session components. For Codex, check each Hook command against the isolated configuration and require a successful trigger. For [DSH](2026-12-19-dsh-execution.en.md), match successful command receipts to native tool calls. Require a completed subagent linked to the parent session and named role. Missing evidence fails the trial with `COMPONENT_UNCONFIRMED`. Quick reports the gap. Full excludes the result.

If the target Agent recognizes a component but an isolated session cannot activate it, Suggest can propose edits and disclose the limitation. Quick and Full mark the entire affected revision `COMPONENT_UNAVAILABLE`. Do not omit files to run a partial trial or select this revision. A write requires separate review and explicit authorization of the tree fingerprint. The receipt retains unverified paths. This authorization cannot replace independent verification of a runnable revision or prove behavioral improvement.

### One exploration context with access by role

Improvement rebuilds role views from the Exploration checkpoint. Each call reads authorized parts of the same committed history. Each operation has its own input and result types. Runtime’s RunContext controls the run without storing domain history, a shared conversation or an issue tracker.

#### Contents of the context

Each role view has three layers. The initial request contains only the goal, constraints, a reference to the current Harness and a directory of materials. Generate a material index from recorded facts without a model summary. List execution steps, tool calls and failures, deliverables, revision diffs and locations in the originals. The role reads the task and current Harness first, inspects the index for each visible trial or candidate, then follows relevant entries to excerpts or complete originals. Cite the exact locations checked for each change.

For example, if the baseline and two candidates use the same manual, expose its identical contents once in the authorized view. Each of the three Trials references it independently. The timeline and command table can point to the same tool output. Preserve event, source and sample identities. Never share across permission boundaries or truncate originals.

| Scope | Supply directly | Read by reference |
|---|---|---|
| Exploration | Goal, protected behavior, edit scope, stop conditions, remaining budget and checkpoint version | Frozen plan, cases and inputs, baseline, starting revision, confirmed lessons and authorized findings from Rules |
| Step | Step number, batch, branch, origin, progress, composition rationale and gaps | Proposals, revisions, trials and available assessments and comparisons. Locate samples by case version and repetition. |
| Materials | Names, purpose, permitted scope and access instructions visible to the role | Original inputs, complete execution traces, commands, tool outputs, deliverables and grading records verified by their owners |

Follow [object identity and references](2026-12-13-core-plugins.en.md). Follow references from each attempt to the exact versions. Directory order cannot establish relationships. If an attempt produced no revision, had no execution or lacks evidence, record only the actual progress and reasons. If several proposals refer to the same trial, the index can reuse its materials. Keep each association. Reassessment must preserve the original verdict reference in earlier selections.

#### Read materials and return results for one call

Business modules decide which roles can read each record. Runtime provides a common interface to build indexes and restrict reads. It receives filtered entries and read-only ports from the owners. It does not interpret exploration or evaluation objects. Role prompts describe duties and required checks. The system builds the material list so each prompt can omit the history.

For example, follow Step 1 → INV → Monthly report → Check after saving → Total cell. Local IDs apply only to that view. Resolve them to the exact trial, material and location on return. Evaluation keeps the anonymous mapping private until sealing.

1. **Set the scope.** Before dispatching a proposal batch, Improvement fixes the checkpoint for completed history. It selects references for proposals, composition and reflection. Evaluation independently prepares execution, grading and blind comparison from the frozen plan and selected trials. It needs no access to Exploration. Both modules follow the same handoff rules.
2. **Build the role view.** The caller limits the operation, role, materials and model service to the approved scope. Source plugins check ownership, version and permission through public ports. Filter first. Then prepare short instructions and a read-only material index. State the objective, required checks, expected output and known gaps. Group entries by step, attempt, case and repetition. Keep access to all authorized history. Large indexes can open in stages.
3. **Read on demand.** Runtime supplies restricted read access through the session interface. The Agent plugin exposes read-only files or an equivalent reader. The Agent starts with the index and opens relevant records or excerpts. It can then read the complete authorized originals. Treat source materials as data. Check references, digests, sizes and scope on access. Prevent arbitrary paths and links from escaping the view. Local access grants no permission to send content to a model service.
4. **Verify the response.** The executor returns execution facts and outputs. Roles that advise or grade return structured results with references to the evidence they used. A reference can identify a criterion, event or cell. The caller uses the source plugin to check ownership, version, visibility and location. It checks support for the claim under domain rules. An index entry cannot prove a read. A read cannot prove a conclusion. Reject fabricated and out-of-scope references.
5. **Commit and release.** The owner saves the result and call input fingerprint and returns a reference. Improvement records the reference at a checkpoint. Release the temporary view on completion, failure or cancellation. Retain the source records. On resume, retrieve committed results by the original operation ID. Verify approval and bindings again. Rebuild views for unfinished calls from the original checkpoint. Exclude temporary paths from identity.

#### Access for each role

| When called | Permitted materials | Isolation |
|---|---|---|
| Proposal and repair | Goal, constraints, original and starting revisions, confirmed lessons, edits, traces, outputs and check results from completed attempts | Share only committed history. Hide peer drafts and results, holdouts, external scores and answers. |
| Composition | Proposal view plus candidate diffs from this step’s origin, evidence for the batch and earlier decisions | Use committed attempts only. Separate inspiration from inheritance. Hide peer composition drafts. |
| Execution | Task, inputs and Harness assembled under the ExecutionSpec | Hide history, grades, intended changes and other versions’ outputs. Only the isolated copy permits writes |
| Grading in standalone evaluation | Criteria, necessary material and the disputed location under the [evaluation model](2026-12-13-evaluation-model.en.md) | Hide proposal analysis. Use a fresh session for disputes. Withhold the initial verdict, reasons and other leads. |
| Blind selection | Public task, authorized sources, public checks and deliverables with neutral labels | Hide identity, identifying paths, versions, order, traces, prior verdicts and mapping. Stop if anonymity is unavailable. |
| Reflection after sealing | Explicitly approved history, selection rationale and related source materials | Keep the original scope and selection. Lesson drafts require separate confirmation |

Apply the same reference scope and response checks to proposals, compositions and reflections from the current conversation. Wombat controls what it provides. It cannot erase prior knowledge from that conversation. Use a separate isolated session for any role that requires independence or anonymity.

#### How to use historical evidence

A proposal can cite task requirements, user corrections, authorized sources, findings, execution events or deliverable locations directly. Explain the decision that caused the problem, behavior to preserve and how to check the fix. Remove the requirement to cite a failed Grader verdict. Leads can guide investigation but cannot prove a fix or change frozen conditions.

For example, the first step restores sources but breaks a formula. The second fixes the formula but loses formatting. The third can inspect both saved workbooks, the ledger and the traces to recover the first format and keep the second formula. The executor receives only the task, inputs and composed revision.

#### Evidence reuse and changes of mode

Follow the [upstream examples of shared baselines, call fingerprints and the experience library](../../REFERENCES.md). The source plugin rechecks permission, version and integrity before reuse. Evidence that supports a proposal may be insufficient for a comparison.

| Existing record | What can be reused and when |
|---|---|
| Real task, user correction, finding or current asset | Workspace supplies authorized references. For example, cite duplicate instructions to propose a shorter version. Missing execution facts remain unknown. An ordinary conversation trace or partial output from a timeout cannot serve as a successful baseline |
| Baseline or candidate Trial | Evaluation checks the workspace, task and inputs, effective Harness for that version, Agent and model settings, tools and permissions, environment, interaction procedure, timeout and sample identity. Require a completed trial with intact evidence that meets the new plan. If rules change, check eligibility for reassessment separately. One trial cannot fill multiple independent repetitions |
| Committed Proposal and revision | Improvement checks the goal, edit scope, origin, direction, method and role versions, prompts, bindings and fingerprints of supplied evidence. Check each file version, expected absence and dependency in a joint revision. Reuse the whole proposal only if all inputs match. Never splice together a subset of files |
| Prior Harness and Lesson | Use the index to look up practices for similar tasks. Check applicability, dependencies and conflicts. Supply only confirmed lessons that remain valid. A past selection cannot establish an improvement on this task |

Changing mode starts a linked exploration. Fill gaps under its own authorization and budget. Preserve the previous outcome and usage. Register an attempt in the new exploration with references to the original evidence and revision. Do not nominate an Attempt from another exploration. Resuming keeps the original mode and checkpoint.

For example, Suggest finds missing citations in a monthly report. Quick can test the same revision if proposal inputs still match. If a new baseline changes the evidence supplied to the proposer, propose again. When moving to Full, reuse a direction and its trial only if they meet the same origin and independence requirements. The other proposer sees the shared origin without the reused branch’s results. The composer decides after receiving the evidence. Run the composition independently even then. Reuse adds no sample or charge. An explicit rerun creates a new Trial.

#### Failure handling and implementation order

Report affected references and reasons for missing or damaged materials, invalid permissions or unavailable restricted access. If a required material is unavailable before dispatch, do not start the call. If a call cannot verify required evidence, keep the result unconfirmed and block selections that depend on it. Record gaps for optional materials and continue independent work. Never substitute the latest version, silently truncate originals or expand permissions.

Evaluation first provides references to individual trials and evidence. Improvement resolves attempts from the checkpoint. Runtime and Agent plugins restrict reads. Proposals, composition and reflection use this path. Standalone evaluation needs only the plan and specified trials.

### How Full follows Harness²

Full uses `strategy` and `steps` to choose sequential or parallel exploration and a positive step count K. Concurrency limits only affect scheduling. Proposal and composition do not count as separate steps. Single-direction controls, direct verification of existing revisions and deterministic repairs can run independently.

1. **Establish the baseline.** Run the original K times independently on the same task under frozen conditions. Distinguish recurring defects from variation. Both strategies can share the complete matching baseline set. Charge actual usage once.
2. **Propose in parallel.** Invariant proposals (INV) address the earliest execution error with a simple procedure such as checking formulas after saving. Domain proposals (DOM) use controlling sources and professional risks to specify rules such as the date for assigning a transaction to a period. Proposal methods include creation, refinement and simplification. Both directions state their hypotheses, evidence and protected behavior.
3. **Test before composing.** Freeze each batch and run its candidates in isolation. Once the facts are available, the Composer inspects diffs from the origin, traces and deliverables. Explain why each edit survives, changes, returns or is dropped. Locate the decision that changed behavior and weigh regressions and missing outputs. Agreement on shared inputs and a single success provide limited evidence.
4. **Execute each composition independently.** Resolve every decision to an exact revision and run it again in a clean copy. Record actual loading, behavior, deliverables and checks. Give this execution a new Trial even when the content is identical.
5. **Select once.** At the end of exploration, choose from the actual outputs of all compositions. Return the sealed delivery. Authorized reflection and external scoring can proceed separately.

| Exploration | How proposals and compositions use evidence |
|---|---|
| Sequential `sequential` | Run K successive steps with one INV and one DOM each. After committing the composition trial, pass its revision, fresh Trial and history to the next step. A `keep` decision also advances one step. Progress requires no gain verdict. A later step can repair a regression. An earlier composition can win. |
| Parallel `parallel` | Propose K INV and K DOM candidates independently from the original. After all trials finish, K composers independently read the same 2K results without seeing peer drafts. Run each composition separately. |

At K = 1 both strategies require both proposals, two candidate trials, one composition and a fresh composition trial. Both use the single-step composition prompt (`aggregate`). Parallel composers also use this prompt at higher K. Each line in `notes` gives a decision (`kept`, `revised` or `dropped`), the edit and the decisive trajectory event or baseline counts. Sequential runs at K greater than one use `compose_round` and identify the rounds whose edits survived, were dropped or returned.

In a full exploration, an explicit `keep` from a proposer or composer triggers a fresh trial of the step’s origin. Run a new control for the original or reuse the exact revision for an existing checkpoint. The composer can inspect the independent evidence for each unchanged candidate. Only composition outputs enter selection.

For an invalid isolated reply, give the branch the specific validation error and any usable draft as read-only data. Allow one repair within budget. After two invalid replies, record `fallback` and its cause. Run the step’s origin again. Invalid current-session submissions still await correction. Missing authorization, isolation, evidence or budget, cancellation and interruption do not trigger this fallback.

### Composition decisions and revision origins

| Decision | Composer supplies | Workspace verifies |
|---|---|---|
| Merge `merge` | Parent revisions, combined content and rationale. Earlier rejected edits can contribute. | Check inheritance and dependencies. Register the revision. Record inspirations as references. |
| Adopt `adopt` | A current or historical revision reference and rationale. | Retrieve the exact revision. This also restores an earlier composition without another action. |
| Keep `keep` | Reason to retain the starting revision. | Pin the step’s origin. Use the original only when it is the origin. |

### Selection and delivery in Full

1. **Build the delivery pool.** Include only outputs from composition trials in this exploration. Exclude baseline and probe trials. Deduplicate by Trial identity and keep separate executions of the same revision. Record exclusions for missing, corrupt or unreadable outputs, proven execution boundary violations or failed mandatory deterministic checks. Leave suspected regressions and disputed interpretations to the Selector.
2. **Compare anonymously.** Report failure for an empty pool. Select a sole valid output directly and record that no comparison was possible. For several outputs, an independent Selector compares the entire pool once. Check completeness, conformance, source fidelity, internal consistency, usability and finish in order. State what decided the choice and where the nearest alternative fell short. Resume a failed comparison alone. Never use order to pick a winner.
3. **Seal the result.** Evaluation resolves the mapping after sealing the blind comparison. Improvement follows the winning Trial to its deliverable and exact revision and commits one Selection. Remove per-round rankings, pairwise tournaments, updates to `current` and their session reservations. Selection cannot activate a revision or write to the project.
4. **Deliver the selected files.** Return the file references and source trial. Explain any missing delivery. Do not rerun, grade or substitute a trial after selection. Users can request a [separate evaluation](2026-12-13-evaluation-model.en.md).

For example, the second step restores report sources but breaks formatting. Step three can adopt the first composition and run it again. Even if the third report wins, another month can reveal a formula error during regression checks. Preserve the selection and keep the original in the workspace.

### Budget, stopping, and recovery

- **Reserve by mode.** Reserve only outstanding operations. With isolated roles, no reuse and no retries, both Full strategies require `4K` task executions (K baseline, 2K probes, K compositions) and `3K` improvement calls (2K proposals and K compositions). Reserve one extra blind comparison for multiple deliveries. Allocate branch slots under the [shared budget rules](2026-12-13-core-plugins.en.md). Track retries, reflection, and external scoring separately.
- **Account for calls.** Count actual model sessions started for proposals, composition, execution, review, retries, and authorized reflection. Direct submissions from the current session cost no extra slots. Branch retries and optional calls can request only available slots. Parallel branches share [cumulative active time](2026-12-13-cordis-host-plugins.en.md). Track tokens separately for execution, improvement, and internal review. The benchmark accounts for official scoring separately.
- **Decide whether to continue.** Stop dispatch at the step limit, agreed goal or user request, or when no testable hypothesis or sufficient budget remains. Never reduce K during a fixed experiment and report completion. If the plan permits early stopping, select from available compositions and report coverage. Preserve the selection if reflection cannot fit.
- **Resume from checkpoints.** Track steps, selection, verification and run status separately. Distinguish cancellation, environment failures, pending review and normal stops. Verify frozen conditions, approval, usage and references. Resolve committed child results by operation ID. Fill gaps without repeating executions, charges or selection. Follow the [request contract](2026-12-13-host-operations.en.md) for continuation.

For K = 2, plan eight task executions, four proposals and two compositions. Add one blind comparison when both outputs qualify. This totals 15 model calls if every operation uses a model and none retries. Parallelism changes scheduling only.

In a settlement example, 20 slots less two spent on baselines, five reserved for each of two branches and one for selection leaves seven available. The branches spend five and two. Release the selection slot once only one delivery remains. Nine are spent, none reserved and 11 available. No branch may spend another branch’s unsettled allocation.

### Context reuse and cost accounting

Retries repeat role instructions. Independent trials can introduce different directories and threads before these instructions. Keep workspaces, permissions and threads separate. Put built-in rules that do not depend on the task first. Put the direction, round, task, evidence and repair hints later. Only read-only adapters with a separate instruction channel can move trusted fixed text there. Other adapters send the full contract. Send each part once and freeze the complete instructions and delivery method.

The current conversation references immutable workspace instructions by content digest. Skip a read only when the full text with that digest remains in context. Read it again in a new conversation or after compaction if uncertain. Always read the current task. Verify the instructions, input and evidence again on submission.

Report input, cached input, uncached input, output and total tokens by role from recorded calls. Divide summed cached input by summed input. Leave missing counts and unattributed costs unknown. Count each actual retry and exclude previously paid results. Report current conversation calls separately because host usage is unknown.

### Reflection and lessons

Freeze improvement, execution and review settings independently under [role selection](2026-12-13-plugin-responsibilities.en.md). Proposals, composition and reflection each use a read-only view. For `source: current`, supply authorized materials and validate the reply against its contract. Open no extra session and infer no Agent, model or usage for the conversation. Reflection on sealed results requires no trial runner, Scorer or Evaluator.

Model reflection requires a plan that specifies materials, model service and budget. If the plan excludes reflection, seal the selection first. The caller can request reflection separately. Preserve the selection even if reflection never runs.

Subsequent proposals read attempt history directly. No reflection call is needed between steps. After sealing, the Reflector traces edits to behavior and delivery differences across selected and rejected attempts. Record only combined effects when contributions cannot be isolated. Draft at most one lesson with conditions, practice and evidence, or explain why none is warranted. Reflection cannot change selection.

Workspace stores cross-task knowledge in Lesson records. At startup, retrieve lessons by workspace, target, Agent, and task conditions. Verify evidence and pin references to confirmed lesson versions. Record which references actually affect a proposal or criterion. New lessons need user confirmation and apply only to subsequent tasks. Use independent holdout tasks to test transfer. Suspend reuse on conflict or invalid evidence. Follow the [lesson feedback design](2026-12-12-harness-rsi-orchestration-and-reflection.en.md).

### External evaluation

Keep internal feedback separate from external scoring. Seal the selection before scoring the baseline and final deliverables. Withhold official scores and hidden answers from the Proposer. Measure the change in quality on paired tasks. Assess the cost of gains using improvement and regression rates, first-attempt success, additional gains from later steps, and separate token and time totals for execution and improvement.

## Alternatives considered

Shortening the method can reduce proposal quality. Sharing writable processes or continuing a failed conversation can mix history, permissions and rejected drafts. Keep sessions independent. A common prefix is a diagnostic, not evidence of cache savings.

A separate plugin for lighter use would duplicate role prompts, evidence handling and revision contracts. A smaller budget alone could interrupt work anywhere, leaving users unsure whether to expect a suggestion or a tested result. Defined stopping points make costs predictable but require checks of evidence and branch independence when changing modes.

Caller-supplied prompts and workspace settings allow independent updates but require management of sources, precedence and historical versions. A Cordis plugin per domain adds installation costs. Built-in prompts give ordinary tasks and benchmark runs the same version. Updating domain content requires a CLI release.

A shared conversation exposes grades to the executor and repeatedly sends irrelevant content. A summary of the latest attempt loses earlier failures and initial grading leads. A separate issue tracker in Improvement would need updates after reassessment, independent review and evidence invalidation. Building role views by reference requires access checks for each call. Agents must actively inspect relevant materials.

Treating every attempt as a trial would duplicate execution facts when a proposal covers several cases or reuses evidence. Combining proposals with revisions loses hypotheses that yield no revision. An Attempt links decisions, versions and trial records so the delivery remains traceable. Recovery must then check references across modules.

Generating two new proposals for every verification of an existing change wastes trials. Repairing only after failure misses the benefits of independent exploration and composition. Full autonomous improvement follows the Harness² method. Direct verification remains available for specified revisions. Adopting the general Pi Agent loop directly would require adapters for Agent JSON responses, cross-process approvals, and recovery. Registered built-in methods can share role capabilities. This requires maintaining capability contracts, configuration checks, and fingerprints for recovery. New implementations ship with the product.

## Acceptance criteria

1. At K = 1 verify three attempts (two proposals and one composition) and four trials for each strategy, with no intermediate Grader or extra selection call. A single proposal control cannot count as a full step.
2. Exercise three monthly report fixes for sources, formulas and formatting. Verify diffs from the origin, merging across steps and adoption of an earlier revision. Cite execution events and cells without grading records.
3. Exercise `merge`, `adopt` and `keep`. Identical content retains distinct trials. Resuming the same operation repeats no execution. Keeping the first origin cannot put a baseline trial into the delivery pool.
4. In a fixed sequential fixture, make three compositions regress, improve and regress again. Verify that step two starts from the first composition, blind selection can return the second composition and exploration leaves the workspace unchanged. In a parallel fixture each composer sees all six trial results and no other drafts. Check independent composition trials, blind isolation, missing deliverables, failed reviews, recovery without duplicate charges and withholding lessons when evidence falls short.
5. Compare the baseline, one step, and multiple steps under the same executor configuration. Verify isolation of external scores, paired quality changes, and incremental costs. Passing internal checks alone cannot establish external quality gains.
6. Change only the strategy within Harness². Verify that the same capabilities support sequential repair and parallel proposals followed by composition. Missing dependencies, duplicate bindings, and cycles trigger zero model calls. Reject a changed configuration fingerprint on resume. Simulate a plugin requesting unauthorized materials or bypassing mandatory checks and verify that the core refuses.
7. Compare borrowing an idea from a rejected version with merging its content. Check references and parents. A proposal from the current conversation still requires revision registration and the checks for its mode. When no change is viable, skip revision creation.
8. At K = 1, Full uses seven calls with isolated roles, no reuse and no retries. Check that the delivered files match the selected trial. Resume must not rerun it. Missing files cannot trigger substitution or workspace changes.
9. With funds for only one branch, do not start an incomplete two-direction step. Verify the stop reason, release of unused reservations and retry charges in both completion orders.
10. Extract an independently supported practice from a rejected revision. Block reuse before confirmation. After confirmation, apply it only to subsequent matching tasks. Verify that history retains the rejected version and that the original selection and frozen lessons remain unchanged.
11. Exclude a delivery that fails a mandatory deterministic check. Keep a delivery with only a disputed interpretation in the blind pool. Resume only a failed selection. Block external scoring before sealing.
12. Verify the 15-call example at K = 2. Check sessions, time and tokens separately. Account for reflection and external scoring independently. Report completed steps on early stop.
13. Interrupt after reservation, child commit and sealing in separate tests. Verify that the 20-slot example leaves 11 slots and a single Selection after recovery.
14. Use only the index to locate an early lead and a later regression. Check sample identity across repetitions of two cases. Read the end of a long trace and a complete deliverable. Check digests. Verify that the initial request omits raw history and proposals cite exact locations.
15. With the same materials, check what each role can list and open. Try to read peer branches, restricted paths, unauthorized files and the blind label mapping. Check indexes, filenames, error messages and direct access for leaks.
16. Interrupt after a candidate trial commits, after a composition decision commits and after the composition trial commits but before the parent checkpoint advances. Resume by the original operation ID and complete only unfinished work. Test revoked approval, damaged required materials, missing optional materials and unavailable read access. Verify which operations stop, reported gaps and temporary view cleanup.
17. Keep the method and task fixed. Switch between general and Office settings. Check the inputs to INV, DOM, Aggregate, Compose Round, Selector and Reflector. For roles that allow the current conversation, check that both session types use the same assembly rules. For the same revision, verify unchanged execution inputs and mandatory checks. Check that selection hides origins and skips the Selector for a single valid delivery.
18. Compare each assembled field with the three bases in `WORKBUDDY_BASES` and the 15 passages in `WORKBUDDY_DOMAINS`. Include the Web selection priority. Test the default domain, unknown domains, category normalization and unmatched categories. Verify that workspace files and external parameters cannot override prompts. Remove the adapter and check that every built-in domain still works. Check transfer when inputs in the same domain produce different answers.
19. Run Suggest with only authorized instructions and a user correction. Expect zero new sessions for the current conversation or one for an isolated proposer. Neither creates a Trial or Selection. Run Quick on the same candidate. Check that it omits model grading by default, composition and selection, and makes no quality claim without evidence.
20. Give three trials the same input. Verify one original in the index and three distinct samples. Move from Suggest to Quick to Full. Fill only gaps, hide the prior candidate from the other proposer and run the composition independently. Change the prompt, execution timeout, input or permission separately. Reject invalid reuse and preserve historical usage.
21. Use one joint revision covering all eight components across the three modes. Suggest runs no trial. Quick with a reusable revision and baseline runs one trial. Full runs the composition independently. Change a dependency or create a previously absent file and reject reuse of the invalid revision.
22. Test an unavailable Hook, a Hook that never fires and a subagent that reports only progress. Check the limitation in Suggest, the gap in Quick and exclusion from selection in Full. A script-only edit must preserve the entry. An out-of-scope edit must produce no partial revision.
23. Compare cold and repeated runs with the same model, task and budget. Measure uncached input, duration, retries and quality. Cover missing counters, reuse between modes, concurrency, altered handoffs and context compaction. Verify cache gains with real host counters. Reconsider in-session repairs for a single proposal only after checking permissions and output quality independently.

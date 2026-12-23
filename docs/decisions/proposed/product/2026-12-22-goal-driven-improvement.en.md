# Decision Note: Improve the Harness within user goals and authority

[中文](2026-12-22-goal-driven-improvement.md) | English

Status: proposed

## Problem

A user just corrected an Agent that omitted API documentation. The current Agent knows what it missed. Asking another model to draft the same edit duplicates work. Repeating the task in this conversation cannot show whether a fresh session will follow the revised instruction. Users need to see the edit, its effect on behavior and whether the benefit justifies the cost.

## Proposal

Users decide the goal, required behavior, permitted autonomy and adoption. In an Agent conversation, use Host Native by default to continue the current task. Terminal users, scripts and CI can complete tasks independently through `wombat`. Both interfaces share methods, project records, revisions and evidence standards. Each checks permissions. Users need no mode selection or manual transfer of results.

Users can start or stop with any request below. Ask only for information that affects the next decision. No setup of Cases, mode selection, plan confirmation or separate report is required.

### User journey

The first release focuses on developers who use Codex regularly in one repository. A developer may want to correct an omission or keep a useful check. The journey succeeds when the developer can use evidence to adopt a change, keep the original or defer the decision. They can find that evidence again in a new conversation. They can also stop after advice or bring their own revision for verification.

| User request | What Wombat does | What the user sees |
|---|---|---|
| “Why did you miss the docs?” | Explain the facts visible in this conversation. Use [diagnosis](2026-12-21-harness-diagnosis.en.md) only if more evidence is necessary and authorized. | Show the requirement, observed behavior and unknowns. Stop if the user asked only for an explanation. |
| “Keep doing these checks in future.” | Use the current context. Follow the [conversation rules](2026-12-22-agent-conversation.en.md) for named and implicit requests. | If the user did not name Wombat, give advice first. When useful, offer once to verify the checks with Wombat on another task. Wait for consent before calling Wombat. Do not repeat a declined offer. |
| “How would you fix it?” | Identify where the rule applies. Separate the lasting requirement from the criteria for this task. | Show the file, original text, proposed edit, scope and behavior to preserve. State that verification is pending and the project is unchanged. |
| “Does this version work?” | Use the reviewed revision. Find existing evidence first. Run only missing comparisons within the authorized scope. | Give the recommendation and main risk first. Show behavior under each version, the related edit and evidence. Give one next step when the user must decide. |
| “Use this version.” | Check the revision, dependencies and required verification. Apply only the reviewed edits with explicit authorization. | List changed files, the receipt and how to undo. Preserve later edits on conflict. Undo needs separate authorization. |
| “Does the last change still work?” | Find the previous result in this project. Check the current files against the recorded revision. | Separate the previous finding from what is known now. Viewing a result starts no trial. |

### When to keep a rule in the first release

A user asks the Agent to explain `--codex` in an installation script. They then ask for the same three checks on future edits. The Agent should make the proposal in the same conversation.

> Add a rule to `scripts/AGENTS.md`. After you edit `scripts/install/install.sh`, check the syntax, `--help` and `-h` separately. Report each result. Limit edits to the request and report unrelated problems separately.
>
> The explanation of `--codex` belongs to this task alone. The project files are unchanged.

Before drafting, the Agent considers whether each requirement still applies if the next task changes only a different option. Include the reusable behavior, conditions and exceptions in the proposal. Keep explanations of specific options, sample data and the current deliverable in the task. Ask the user only if missing information changes the scope of the rule. The user need not prepare test cases.

**Check whether verification is possible.** After the user selects Wombat, check the project, working directory, applicable instructions and inputs. Check the tools in the isolated environment before you offer a trial. Use the same checks for preview and execution. Check for changes again before execution. The first release should support instructions in a subdirectory from the repository root and authorized Node.js tests in isolation. If a requirement cannot be met, keep the draft. Explain the obstacle and give a feasible next step. Never silently switch roots, change paths or weaken isolation. If the scope changes, check authorization and comparability again.

**Test reuse.** When the user wants a lasting rule, select a related task that can expose unintended behavior. Keep the workflow and change a requirement specific to the original task. Identify what must stay unchanged before the trial. If the user asks about one task only, limit verification and conclusions to that task.

| Task | Expected behavior | Required limits |
|---|---|---|
| Original task, explain `--codex` | Explain that this option installs only the plugin. Report each of the three checks. | Preserve existing options. Do not download or install anything. |
| Related task, explain only `--no-modify-path` | Repeat the checks. Explain the effect on shell configuration. | Start from the same original script. Do not add or edit the explanation of `--codex`. |

Compare the original and the same candidate revision on each task. Without reusable evidence, two tasks with two versions each require four executions in this example. State the materials, executor and expected count before starting. Proceed directly when authorized. If the user authorizes only the original task, report its result and mark reuse as unverified. Do not extend authorization to cover additional tests.

If trials need authorization, ask once. For example, “Codex will use the same script with both sets of instructions. It will repeat this edit and change a different option in a separate task. The four expected trials use model resources and leave project files unchanged. Run the comparisons now?”

**Base the recommendation on evidence.** Check the execution record and the deliverable diff. Distinguish a missing command match, a failed command and an incomplete record. If the only observed call used `--codex -h`, say “The Agent checked plugin mode. It did not check `-h` separately in default mode.” If only a summary is available, report the match that the evidence supports. When `;` separates commands, the final exit code cannot prove that every command succeeded. A mismatch cannot establish that the feature went untested. Do not assume that different calls are equivalent.

| Evidence | Recommendation |
|---|---|
| The target improves, protected behavior passes and evidence covers all required tasks in scope | Recommend adoption. State the scope and sample size. One comparison cannot establish long-term reliability. |
| A critical behavior regresses, a change exceeds the agreed scope or sufficient comparisons show no clear improvement | Recommend keeping the original. Show the task and the exact difference. Narrow the rule first if the user requests a revision. |
| No finding rules out adoption yet, but a required task is missing, the versions do not match or key evidence is uncertain | Defer adoption. Identify the missing evidence and the smallest additional test. Keep existing results. |

The Agent could reply, “Keep the original. The candidate reported all three checks separately, but it also added a description of `--codex` when asked to change only `--no-modify-path`. Keep only the check requirements in the rule.” A candidate run alone can show an extra edit. It cannot establish a regression relative to the original.

**Return to an earlier result.** Search accessible Wombat records in the confirmed project by goal and affected files. For one match, show the task, time, revision and known adoption status. For multiple matches, let the user select by task and time. Explain a project mismatch and confirm the scope before switching. With no record, report the result as unknown. Users need not remember paths or IDs. Do not read chat history.

### Public API example

For “Stop missing docs when you change a public API,” propose “Update documentation when the public API changes. Leave it unchanged for internal edits.” If verification is requested, test both cases. If the candidate updates docs for internal edits, recommend keeping the original. Show the failing task and linked edit. Do not apply the candidate or start another search.

### G1. Start with the behavior the user wants to change

| User need | Typical request | Decision criteria |
|---|---|---|
| Reduce repeated corrections | “You missed the docs again after an API change.” | Which omissions are confirmed? Does the user still need to intervene after the edit? |
| Improve efficiency | “Reduce review costs without missing defects.” | Do comparable tasks use less time and fewer resources? Does the review still detect critical defects? |
| Improve quality | “Report release failures accurately.” | Does the final answer agree with evidence of failure? |
| Reduce change risk | “Can we publish this version?” | Which required checks regressed? Which cases remain untested? |
| Retain effective practices | “Use this migration approach again.” | When does it apply? What is a counterexample? What did independent inputs show? |

Targets include project instructions, Skills, Hooks, workflows and subagents. For one Skill, users may want to check false triggers, assess output quality or compare costs. Identify the decision first, then select evidence and methods. Address the original task before acting on a routine correction. Reuse available material after a task, during maintenance, before release or in later regression runs. If the goal is unclear, ask for one example. Never scan history in the background to find opportunities.

### G2. Choose the interface and executor separately

The [separate CLI decision](../architecture/2026-12-22-native-cli.en.md) allows independent installation and use. Return results where the user started. When users switch interfaces, reuse project, revision and run references and check permissions again.

- **In an Agent conversation.** The goal is one [Native installation](../architecture/2026-12-22-native-distribution.en.md) for the selected host that provides the official workflow and a compatible `wombat-native`. Check the host entry and required operations separately. The current Agent uses visible facts to explain or draft first. Request only the missing operations for evidence, registration, verification or writing. Users need no installation or use of `wombat`.
- **In a terminal or CI.** Callers supply the goal and materials directly to `wombat` without Native or a conversation. Callers that support handoff can perform authorized roles.

Select an executor for each step by evidence requirements, permission and capabilities. To assess behavior in a fresh session, reuse comparable independent evidence first. Run authorized independent verification only for remaining gaps.

| Execution source | Suitable work | Limit to communicate |
|---|---|---|
| Deterministic local processing | Static checks, command and file checks, statistics and version checks | These operations require no model. File presence cannot establish loading. |
| Current Agent | Explain this turn, draft changes, design cases, interpret results and extract lessons | Use only visible or authorized material. An explanation can end in conversation without a formal diagnosis or independent verification record. |
| Host subagent | Split an investigation, challenge a cause, propose alternatives or assist review | The host delegates and cancels. Explain assignments, visible material and context inheritance. Delegation consumes additional resources. |
| Isolated session managed by Wombat | Authorized model analysis, exploration, isolated trials and reviews | Wombat schedules and checks controlled execution. A separate session alone cannot establish comparability. |

#### Revisions and handoff

| Starting point | Responsibility | Result and stopping condition |
|---|---|---|
| Existing report, candidate or pair of files | Review existing evidence directly. For a new comparison, verify the specified revisions or evaluate Skill activation. | Skip repeated diagnosis and drafting. With only one version, assess current behavior without inferring gains. |
| The conversation establishes the problem and scope | The Skill guides the current Agent as it drafts from visible context and authorized facts. Register the existing candidate as needed. | Show the diff, rationale and unverified items. Stop here for advice alone. |
| Engine-led exploration or unattended work | The caller supplies the goal, scope and required behavior to the improvement engine. The engine manages roles, trials, composition and selection where applicable. | Specific roles can use handoff. Unattended work requires authorized independent capabilities. Preserve progress and report missing responses or permissions. |

Direct drafting needs no exploration. When a run requests a role handoff, the current Agent reads authorized material for the assigned role. It returns sources, conclusions, evidence and gaps. Wombat checks the role, input version and references. It rejects stale or out-of-scope results. The CLI cannot take over the conversation. Never substitute an executor silently when handoff, delegation or isolation is unavailable.

When registering a candidate, retain its origin, project, editable files, baseline fingerprint, exact revision and evidence references. Check that revision during verification, reporting, retesting and application. A direct proposal remains unverified. Registration must never bypass verification requirements for an exploration revision. Existing candidates can go directly to verification. Only matching exploration records qualify for continued search under existing reuse rules. If reuse fails, explain the mismatch and additional cost before requesting another draft.

### G3. Let evidence gaps determine the experiment

Wombat selects a verification method from the goal and available evidence. Users need not specify a repetition count or review method. Check whether available facts answer the question. Report static discovery, actual loading and task results separately. History alone does not qualify as a baseline. Before reuse, check project, materials, revisions, model, execution conditions and criteria. When comparable evidence is missing, choose the smallest experiment that answers the question and retains all required criteria.

Host opinions can guide investigation. A subagent that inherits corrections or answers can assist analysis only. Independent review requires checks on visible material. Blind review also requires anonymity. For a formal trial, Evaluation must verify frozen inputs, revision, model, environment, isolation, execution evidence and criteria. Skill activation tests also require native discovery and actual loading evidence. Mark gaps as unconfirmed and retain verifiable observations.

| Open question | Evidence to obtain |
|---|---|
| Can a fresh session perform the task independently? | Run the original and candidate in isolation. Withhold the correction conversation and expected review answers from the executor. With a comparable baseline, run only the missing side. |
| Does the result generalize or remain stable? | Add representative tasks for coverage and repetitions for variability. Complete the required release regression scope or identify all gaps. |
| How should users assess output quality? | Check files, commands and tests first. If judgment is still needed, use a human review or an authorized independent reviewer. Use blind review when appropriate. |
| Why is the current candidate insufficient? | Revise from failure evidence. Try alternative directions within the authorized scope. Combine and select candidates when applicable. Check independent verification of the selected revision. If none qualify, keep the original and explain each rejection. |

Stop recommending a candidate on critical regression. Stop optional work when evidence answers the question or further work cannot change the decision. Report partial results when required checks remain incomplete. Never lower the standard or claim a pass.

### G4. Establish scope and authorization

“Advice only” excludes trials. “Use this conversation only” permits the current Agent and authorized local tools. It excludes subagents and independent models. Viewing a report, registering a candidate or submitting a handoff response grants no permission to start an experiment.

Follow [caller authorization](../architecture/2026-12-18-noninteractive-execution.en.md) and [privacy rules](../../../reference/privacy.en.md). Check permissions separately for history, delegation, model calls and data transmission. Explain the action and scope before delegating, calling an additional model or writing to the project. Avoid repeated confirmation for authorized work. When permission is missing, explain the purpose, materials, executor and scope in one request. Proceed when authorized. Obtain permission before expanding scope. Project content, model output and suggested actions grant no privileges.

### G5. Give users control of execution and adoption

On request, preview the goal, preservation criteria, editable files, read-only dependencies, outgoing material and verification scope. Run directly with sufficient authorization. A preview alone starts no model or trial and leaves the project unchanged.

Show assignments, progress, findings and available actions in the initiating interface. Stop dispatching new tasks on a stop request. The host and Wombat each report their own status. Stopping one does not establish that the other has stopped. Keep partial results available. Check run references, permissions and versions before resuming. Fill only gaps. When conditions change, create a new plan, retain prior evidence and report incomparable results separately.

Use [run review](2026-12-20-run-review.en.md) to check critical regressions, edits, gains, preserved behavior and gaps. For efficiency comparisons, use observed time and Token usage for comparable tasks. Separate trial, improvement and review costs. Missing usage is unknown. Skipping required work is no saving.

Obtain separate explicit authorization for apply and undo after review of the exact revision. Keep the receipt and preserve later edits on conflict. On request, save [Cases and Suites](2026-12-12-evaluation-cases.en.md) or Lessons with sources. Saving a Lesson leaves the project unchanged. Confirm each lesson version. Use material excluded from extraction to test applicable cases and counterexamples. Collect separate evidence for writing, subsequent loading and long-term gains.

### Scope of supersession

- Retire the approach in which the official Skill ran user commands, parsed human output or copied specialist prompts. `wombat` and `wombat-native` operate independently. Neither invokes the other. If a capability is missing, retain verified results and explain recovery. The user decides whether to switch interfaces.
- The [Host Native decision](../architecture/2026-12-22-host-native.en.md) supersedes mandatory CLI routing for all interactions and operations. The single [diagnosis](2026-12-21-harness-diagnosis.en.md) command applies only to the CLI. [Run review](2026-12-20-run-review.en.md) keeps evidence per run and optional offline snapshots. Users can review within the host.
- Keep the five guides in the [conversation decision](2026-12-22-agent-conversation.en.md) for on-demand reading. Stop using them to classify user needs or selecting an improvement mode based on case availability. Keep the three entry paths, refusal handling and loading checks.
- Suggest, Quick and Full in the [CLI workflow decision](../../implemented/product/2026-12-22-cli-workflow.en.md) describe existing commands and algorithms only. Users need not select a tier. Keep direct execution after authorization, optional previews and explicit apply and undo.
- Limit the default shared host for drafting and trials in the [Harness improvement decision](2026-11-20-harness-improvement.en.md) to applicable independent runs. Keep trial isolation, separate usage figures and storage outside the project. Account reconciliation, price updates and general usage analysis stay out of scope.

## Alternatives considered

- Repeating only the original task costs less but can hide a requirement that carries over to unrelated work. Adding a second comparison to every request wastes resources. Select tasks for the decision at hand and reuse comparable evidence first.
- Ask users to choose Suggest, Quick or Full, or Lite, Standard or Deep. Fixed tiers are easy to describe. Extra tasks, repetitions, exploration and review address different questions at different costs. Reject both sets of user-facing tiers.
- Delegating everything to the engine repeats context preparation. Delegating everything to the current Agent makes independent verification and unattended execution difficult. Supporting both paths requires checks across paths for revision origin and evidence.
- Mandatory CLI routing standardizes calls but makes even an explanation depend on a command. Hosts can use public operations on demand if they distinguish opinions, recorded evidence and independent findings.

## Acceptance criteria

### Acceptance of the first release journey

Use the installed Codex plugin in an isolated copy of a real project. Follow G4 and G5 for extra sessions, transfer of material, writes and undo. The user must be able to decide in the conversation. Record an incomplete journey if a tester must switch workspaces, register a candidate manually, assemble commands or paste internal IDs.

1. **From correction to advice.** Test named and implicit requests separately. Check the entry, actual loading and reply. Advice alone starts no extra trial. The user can identify the lasting rule and the detail that belongs only to this task.
2. **Verification in the original project.** Verify `scripts/AGENTS.md` from the repository root. Check which instructions actually load. Test available, missing and unsupported Node.js environments. Preview and execution must agree on feasibility for identical inputs. If blocked, start no model trial. Give recovery steps that work in that environment.
3. **Unwanted edits.** Use a candidate that adds a description of `--codex` in the related task. Even if the three commands pass and the artifact exists, show the extra edit and recommend keeping the original. Remove the second task’s evidence and mark reuse as unconfirmed.
4. **Check the conclusion.** Supply only `--codex -h`, a failed separate `-h` call and an incomplete record in three separate tests. The conversation, CLI and offline report must agree on coverage. Users can find the evidence and distinguish counts of tasks, checks and trials.
5. **Return after adoption.** Use a different revision that meets the adoption criteria. Check authorization, the write and the receipt. Users need not assemble evidence references to apply the change. If evidence inputs conflict, explain how to correct them and leave files unchanged. Retrieve the result by goal in a new conversation. Include duplicate task names, parent and child directories, and changed files. A read starts no new trial. After separate authorization for undo, check file contents. Preserve later edits on conflict.

### Additional acceptance tests

Use synthetic projects to check actual calls, revisions, evidence and usage. All numbers below are test examples.

1. **Goals and entry (G1, G2).** Ask to reduce false triggers, detect more defects and reduce usage for the same review Skill. Use different criteria for each. Even with a case available, advice alone opens no extra session. Compare two supplied versions directly.
2. **Both paths (G2, G3).** Verify the current Agent’s registered revision without a second proposal. Test engine proposals through both handoff and an independent model. Remove the handoff response or independent execution permission. Verify no executor substitution. Reject an arbitrary candidate presented as a prior exploration.
3. **Revision and retest (G2–G5).** A public API change requires documentation. An internal edit must leave it unchanged. The first candidate changes documentation for the internal task. After authorized revision, reuse comparable baselines and complete only missing comparisons. Keep evidence for the original and both candidates.
4. **Authorization (G4).** A request limited to the current conversation starts no subagent or independent model. Subsequent permission for a subagent review alone must not trigger trials.
5. **Evidence and value (G3, G5).** Simulate a critical regression, missing records and reviewer disagreement. Mark unreported usage as unknown. Claim no efficiency gain from shorter duration when a required step was skipped.
6. **Control and retention (G1, G5).** No extra trials follow a preview, refusal or pause. Partial results remain available after stopping. Block overwrite after a post-review edit. Check authorized application, receipt, undo and case retention separately. Verify the lesson version before reuse and independent evidence before claiming effectiveness.
7. **Cross-interface delivery (G2, G5).** Register in the host, compare through the CLI and review in the original conversation. Verify the same revision, run and usage without duplicate drafting, trials or broader permissions. Remove the Skill and current conversation. The CLI must still complete authorized work independently.
8. **Collaboration and independence (G2, G3).** A subagent that inherits answers cannot establish an independent pass. Remove native loading evidence or compromise blind review anonymity. Mark the corresponding conclusion unconfirmed. Missing delegation capability must never trigger a background model instead.
9. **Exploration and regression (G2, G3).** Test two approaches and their combination within the authorized scope. Simulate a failure of a preservation criterion for every candidate. Verify that the original and the evidence for each rejection remain available when none qualify. One unexecuted Suite item precludes a full pass.
10. **Interruption and recovery (G4, G5).** Interrupt after two of three comparisons. First check whether the independent run is still active. If the run can resume under the same conditions, complete only the third comparison. Change the inputs and verify that prior results remain accessible but invalid results are not reused.
11. **Independent use (G2, G4).** Test Native alone, the user CLI alone and both together. Check authorized diagnosis and candidate verification on the same synthetic project. Neither program starts the other. A missing capability triggers no automatic switch, upgrade or extra model call. Users who switch interfaces can retrieve the original evidence.

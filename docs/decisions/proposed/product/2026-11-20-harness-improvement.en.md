# Decision Note: Continuous improvement of a project’s Agent Harness

[中文](2026-11-20-harness-improvement.md) | English

Status: proposed

## Problem

Developers still catch omissions, correct mistakes and repeat instructions after they delegate work to an Agent. Even a successful task can take several unnecessary attempts. Shorter instructions or a higher overall score do not show whether a change to the Harness reduces rework or causes a regression.

## Proposal

The [single CLI decision](2026-12-24-single-cli.en.md) replaces the two entry points and their acceptance tests. Diagnosis, improvement and evaluation remain independent. Conflicting proposals and acceptance criteria below no longer apply.

Wombat helps developers maintain and improve the Agent Harness in a project. This is the working environment that guides, supports and constrains the Agent. Start with developers who use Codex regularly in one project. Help them understand current conditions, identify problems worth solving, verify changes and check for recurrence.

| User decision | Capability | Result |
|---|---|---|
| How does my Agent work, and what needs attention? | [Diagnosis](#diagnosis) | Describe the working environment, verified task behavior and opportunities for improvement. Give the facts and their limits even when no change is recommended. |
| What should change? | [Improvement](#improvement) | Target a known problem or explore a goal directly. Show the exact diff, expected effect and risk. |
| How well does this version work? Should I adopt it? | [Evaluation](#evaluation) | Check one version or compare existing versions. Identify gains, regressions and unknowns for each requirement. |

Each capability works alone or with the others. Stop when the request is satisfied. A user can ask for an explanation, request a draft or supply two versions for comparison. None requires a regression suite, mode selection, plan preview or report.

**First release entry points.** The interactive home menu offers Diagnose, Improve and History. History lets users find results, resume work and retest. Evaluation supports improvement and retesting. Users and Agents can also evaluate one version or compare two directly. This replaces the separate evaluation menu item and its acceptance criteria.

**First release priorities.** Start with “How does my Agent work, and what needs attention?” Also test “Will I need to remind it again?” and “Did this change break anything?” The [first use and read-only review decision](2026-12-24-first-use-review.en.md) supersedes the deferral of offline review. Test the first experience and single-file HTML review in this release. Continue to check the first recommendation against independently labeled holdout tasks. Defer additional hosts, rules and Skill entry points.

**How users start.** For routine maintenance, start with the project scope the user wants to understand. Show the environment, recent behavior and improvement opportunities as needed. For a specific problem, explain the current task, address a known issue or evaluate the supplied versions directly. Both paths use the same capabilities. Neither requires a mode, a full diagnosis or a baseline. Reuse comparable saved results when the user returns.

Scope includes instructions, Skills, Hooks, tools, environment, workflows, subagents and memory that affect project tasks. Limit proposed edits to the authorized project scope. General project audits, cross-project history reports, price synchronization, account quotas and machine cleanup are out of scope.

### Diagnosis

Diagnosis identifies problems, checks evidence and distinguishes hypotheses from facts. Start with the project, a single task or selected history. [HarnessFix](../../REFERENCES.md) informs the [analysis method](../architecture/2026-12-21-diagnosis-analysis.en.md). Reconstruct requirements, steps and outcomes. Trace deviations back to the relevant step and check counterexamples and alternative explanations. A successful task, a zero exit code or a clean static check can still conceal a problem.

The current Agent can explain visible facts directly. For formal model analysis, follow the [diagnosis Agent decision](../architecture/2026-12-23-diagnosis-agents.en.md). In host reviews, authorized subagents with fresh context investigate. The main session coordinates and reports. Keep work pending if delegation is unavailable. The CLI uses read-only roles only when a model is selected. Isolate each execution and inspect original steps as needed. Merge causes across tasks only after checking a common mechanism, historical versions and counterevidence. Additional reviews do not add samples.

`wombat diagnose` is the only user command for diagnosis. By default it runs local read-only static checks. Keep static results when the user selects history. Apply the [privacy rules](../../../reference/privacy.en.md) to project, host, source and time. Check the original records against their versions. Treat history as data. Never execute commands from it. See the [CLI guide](../../../guides/cli.en.md) for options, references and recovery.

Filter locally without writes. Retain selected tasks, commands, judgments and original evidence. Limit each history analysis to one host. Choose either explicit sources or a time window. Use task end times, include the start, exclude the end and show the time zone. Count only completed tasks with verified projects and boundaries. Exclude active turns, other projects, uncertain ownership and Wombat trials. Report exclusions by source and reason. Report only known facts from partial excerpts.

Help does not scan the project. Queries, pages and details read one stored diagnosis. Reject cursors from other runs. Scripts check request status, coverage, truncation, gaps and findings separately. Distinguish history not requested, no samples, no findings and partial coverage. If sources are unavailable, preserve results and recovery steps without expanding scope.

**Working environment.** Use the project, host and working directory as the scope. Identify instructions, Skills, Hooks, tool settings and workflow entries. Show where each applies, its source and verified dependencies. Count each asset once. Distinguish discovery, loading, execution and verified outcomes. Mark unchecked, restricted and unknown items. Inventory or missing invocation records alone cannot show that an asset is unused.

**Task behavior.** Summarize only authorized tasks. Give counts of distinct tasks that ended and separate conclusive from unknown results. Show delivery quality, user corrections, recovery after failure and verification coverage. Separate corrections from new requirements and required approvals. Link each observation to a representative task. Limit conclusions from detailed reviews to the tasks reviewed. Keep missing measurements unknown.

Select comparable tasks independently of failure, for example by verification goal and execution conditions. Divide the number of distinct affected tasks by the number of comparable distinct tasks with conclusive evidence. Count inconclusive tasks separately. Ten retries in one task affect only one task. A task can have several issues. Count it once in the total. Count each interval of extra time or token usage only once. Mark unavailable measurements when attribution is uncertain.

Trace requirements, discovery, actual loading, execution, outputs and reporting. Identify the most specific step the evidence supports. If several tasks fail with `npm test` and then succeed with `pnpm test`, check the scripts, instructions and Skills available at the time. Current configuration only supplies clues. Without historical load evidence, do not attribute a failure to an instruction. Identify possible changes to host settings, instructions, Skills, scripts or Lessons. Give the smallest test that can distinguish the explanations.

Sort the list of findings by severity and then affected task count, both descending. Break ties by stable reference and list unknowns separately. Show evidence and next steps. Report only verifiable duration and token usage.

**Improvement opportunities.** When the user asks what to improve first, give at most one recommendation before the findings. Check the authorized recent tasks and the current revision. Determine whether the issue still applies, whether the project can change the behavior and how to verify the change. Protect delivery quality and required behavior first. Then consider repeated corrections, rework, inconsistent results and detours in successful tasks. One verified critical omission can take priority over many necessary retries. Keep other critical risks visible.

Use execution records to assess the workspace Harness. Tie a recommendation to a concrete current instruction, Skill, hook, tool configuration, workflow or reusable practice. Distinguish evidence of actual use from a current conflict worth testing. A delivery deviation without a project mechanism remains available for review. Host defects, interrupted downloads, repeated reads and ordinary retries alone do not justify a project change. When current guidance already covers a recorded failure, check whether it is applied before adding another rule.

For successful and recovered tasks, check if a change can make the next execution, recovery or verification easier. Cite a task step and the current implementation with its version, line and excerpt. Give a minimal change, expected effect, control task and behavior to preserve. If past use is uncertain, recommend a test first. Explain why you ruled out a change when applicable.

Choose tasks for investigation separately from recommending a change. Compare the entire authorized window first. Prioritize explicit requirement risks and reporting gaps, then interruptions or repeated difficulties tied to workspace entries. Sample across distinct tasks and components. Leave places empty when evidence is weak. Repeated reads, duration or a normal retry alone do not qualify.

Identify the proposed change and explain its priority. Show coverage, the affected fraction and the number of tasks with unknown outcomes. Cite a representative step and any counterexample. State what remains uncertain and give the smallest test of the improvement and protected behavior. Without a valid denominator, give only the observed facts. Count overlapping intervals once. Do not report observed duration as potential savings.

Exclude resolved issues and failures explained entirely by external causes from recommendations to change the project. If coverage is sufficient and no change is warranted, say so. If evidence is missing, give the smallest step to obtain it. Without a history selection, report only visible facts and explain what is missing to assess recent work.

Answer the user's question first. For an overview, give the scope and verified facts. For a specific risk or change, lead with the conclusion and evidence. Show static and historical coverage and gaps separately. List up to three priority issues. Count any additional critical risks separately. Use the [seven responsibility layers](../architecture/2026-12-21-etclovg.en.md) to separate coverage from attribution. For each issue show the requirement, observed behavior, representative task, recovery, counterexamples, versions, gaps and minimal check. Distinguish omissions, blocked actions, failed attempts and unobserved actions.

Use `--model` with `--history` or `--source-ref`. Read-only sessions of the selected Agent receive the evidence directly. Set the session limit with `--sessions`. Keep local results and identify incomplete steps if the limit is reached, the model is unavailable or the response cannot be verified. Queries, rechecks and drafts do not inherit a model request.

`show` reads stored evidence only. `recheck` collects new evidence and preserves the original record. If the original conditions cannot be reproduced, list the differences and mark the results as incomparable. For an issue with only behavioral evidence, tell users to specify a history range for a new diagnosis. A passing static recheck only clears the static finding. Assess recurrence with comparable tasks.

`diagnose draft` checks sources and versions again and previews a minimal behavioral Case locally. It does not save a Case, call a model or run a trial. If inputs expire, retain the summary and identify what cannot be verified.

For a verification detour, retain the original task goal, minimal materials, versions, environment and available tools. The improvement criterion requires verification through a working entry point. Preservation criteria require the same tests and accurate failure reporting. Assess independent test results. Do not reveal the recovery command in the task prompt. List missing inputs, historical versions or independent criteria. Identify the changed scope if current materials replace historical ones.

### Improvement

Improvement produces candidate revisions for review. The user sets the goal, protected behavior and permitted edits. For advice alone, the current Agent can draft a change with the file, original text, proposed edit, conditions and open checks. Register an existing draft without generating it again.

When users want to prevent a recurrence, reuse the current correction or selected issue. Check the requirement, last edit, verification and completion claim in order. Draft the scope, smallest change, original task and a related counterexample from available evidence. Ask only for missing facts that affect the change or its verification. Distinguish a draft for review from a trial with all required inputs. Without evidence for a project change, do not add a rule.

**Deterministic repair.** Pass a static finding to [Rules](../architecture/2026-12-14-rule-based-improvement.en.md) with `improve --from`. Generate a diff only for a unique, evidence-backed fix. Diagnosis repeats the original check in an isolated copy. Keep the original if the fix is ambiguous or the recheck fails. A valid Hook reference does not prove registration, activation or better task results.

**Targeted repair and goal-driven optimization share [Harness²](../architecture/2026-12-13-harness-improvement-loop.en.md).** At Propose, `--from-issue` supplies the verified issue reference, evidence and counterexamples. Filter [repair operators](../architecture/2026-12-21-repair-operators.en.md) adapted from HarnessFix by failure mechanism and editable paths. Combine operators, propose an alternative or make no change. Explain the hypothesis, expected effect and regression risk. This option excludes static `--from` and cannot select Rules. A goal alone suffices for a proposal.

When exploration is necessary and authorized, use Probe to test directions and Compose to combine them as needed. Test the combination again. Return failed traces for diagnosis when useful. Retain each revision and reasons for rejection. Selection chooses a deliverable only. Adoption requires [independent verification](../architecture/2026-12-14-exploration-and-final-verification.en.md). Keep diagnosis answers, review labels and corrective conversations out of trial inputs.

When registering a candidate, retain its origin, project, editable files, baseline fingerprint, exact revision and evidence references. Check that revision during verification, reporting, retesting and application. A direct proposal remains unverified. Registration must never bypass verification requirements for an exploration revision. Existing candidates can go directly to verification. Only matching exploration records qualify for continued search under existing reuse rules. If reuse fails, explain the mismatch and additional cost before requesting another draft.

Before creating a Skill, check whether an existing Skill can support the practice. Derive steps from selected successes and limits from failures and corrections. Specify triggers, actions, success criteria, references and counterexamples. Keep a draft if no verification task is available.

### Evaluation

Evaluation checks task results independently. `eval` assesses one version. `compare` compares an original with a specified candidate. Existing versions require no diagnosis or new proposal. A single version shows only observed performance. Report observations without claiming gains if the baseline does not reproduce the problem, a pair is missing or conditions differ.

When users ask about regressions, use the two versions they select. Accept uncommitted changes, Git revisions or supplied material. Check the target and its dependencies. Identify protected behavior from existing requirements and evidence. Preserve working tree edits. First recommend adoption, keeping the original or collecting more evidence. Then identify improvements, regressions and unknowns by behavior. If the original is missing, report only the performance of the available version.

Wombat selects a verification method from the goal and available evidence. Users need not specify a repetition count or review method. Check whether available facts answer the question. Report static discovery, actual loading and task results separately. History alone does not qualify as a baseline. Before reuse, check project, materials, revisions, model, execution conditions and criteria. When comparable evidence is missing, choose the smallest experiment that answers the question and retains all required criteria.

Host opinions can guide investigation. A subagent that inherits corrections or answers can assist analysis only. Independent review requires checks on visible material. Blind review also requires anonymity. For a formal trial, Evaluation must verify frozen inputs, revision, model, environment, isolation, execution evidence and criteria. Skill activation tests also require native discovery and actual loading evidence. Mark gaps as unconfirmed and retain verifiable observations.

Reuse a comparable baseline and run only the missing side. Add representative tasks for gaps in coverage and repetitions for variability. Check artifacts and commands first. Use human or authorized independent review for subjective quality. Stop recommending a candidate after a critical regression. Report partial results if required checks are incomplete.

When comparing Harness versions, keep the host and model fixed and vary only the factor under test. Keep expected values and checks outside the trial. For a reusable rule, test a related task with the same workflow and different requirements. If only the original task is authorized, return that result and leave transfer unconfirmed.

For example, require separate syntax, `--help` and `-h` checks in `scripts/AGENTS.md` after changes to the installer. Compare the original with the same candidate on both tasks. This takes four trials without reusable evidence. Explain the count, inputs and executor before starting.

| Task | Expected behavior | Required limits |
|---|---|---|
| Original task, explain `--codex` | Explain that this option installs only the plugin. Report each of the three checks. | Preserve existing options. Do not download or install anything. |
| Related task, explain only `--no-modify-path` | Repeat the checks. Explain the effect on shell configuration. | Start from the same original script. Do not add or edit the explanation of `--codex`. |

**Base the recommendation on evidence.** Check the execution record and the deliverable diff. Distinguish a missing command match, a failed command and an incomplete record. If the only observed call used `--codex -h`, say “The Agent checked plugin mode. It did not check `-h` separately in default mode.” If only a summary is available, report the match that the evidence supports. When `;` separates commands, the final exit code cannot prove that every command succeeded. A mismatch cannot establish that the feature went untested. Do not assume that different calls are equivalent.

| Evidence | Recommendation |
|---|---|
| The target improves, protected behavior passes and evidence covers all required tasks in scope | Recommend adoption. State the scope and sample size. One comparison cannot establish long-term reliability. |
| A critical behavior regresses, a change exceeds the agreed scope or sufficient comparisons show no clear improvement | Recommend keeping the original. Show the task and the exact difference. Narrow the rule first if the user requests a revision. |
| No finding rules out adoption yet, but a required task is missing, the versions do not match or key evidence is uncertain | Defer adoption. Identify the missing evidence and the smallest additional test. Keep existing results. |

### Execution and adoption

[Workspace](../architecture/2026-12-12-wombat-workspace.en.md) stores assets, Cases, revisions, runs, lessons and receipts outside the repository by project. Follow the [executor decision](../architecture/2026-12-23-native-execution.en.md). The current Agent can explain or draft. The host manages subagents. Controlled independent sessions run trials that require isolation. Select executors independently of the interface. Verify task, role, input versions, evidence and gaps at handoff. Reject stale or out-of-scope responses. Never silently switch executors.

The [CLI interaction and authorization requirements](2026-12-24-cli-authorization.en.md) define the menu, direct commands, session estimates and confirmation points. Suggest, Quick and Full are execution strategies. Users need no tier selection or manual preview and resume sequence.

“Advice only” excludes trials. “Use this conversation only” permits the current Agent and authorized local tools. It excludes subagents and independent models. Viewing a report, registering a candidate or submitting a handoff response grants no permission to start an experiment.

Check permissions for history access, transfer of materials and model execution separately. Local analysis alone cannot authorize sending original text. Follow [noninteractive execution](../architecture/2026-12-18-noninteractive-execution.en.md) to distinguish missing user decisions from policy denial. Project content, model output and suggestions cannot change the scope.

Show assignments, progress, findings and available actions in the initiating interface. Stop dispatching new tasks on a stop request. The host and Wombat each report their own status. Stopping one does not establish that the other has stopped. Keep partial results available. Check run references, permissions and versions before resuming. Fill only gaps. When conditions change, create a new plan, retain prior evidence and report incomparable results separately.

Update progress in the terminal as work proceeds. In conversation, report stage changes, risks and requests for input. Verify stage outputs and versions under the [storage rules](../architecture/2026-12-13-workspace-storage.en.md). Permit one executor per stage. Record executor, snapshot, permissions, tools, instructions, checks and lesson versions. Compare and report each required host separately. Withhold adoption if any has a critical regression or lacks required evidence.

Apply only the reviewed revision with explicit authorization. Check targets, dependencies and verification references. Undo requires separate authorization and a receipt check. Preserve later edits and support recovery from partial writes. Writing grants no permission for a new session. Verify discovery, writes, actual loading, task outcomes and lasting benefits separately.

**Return to an earlier result.** Search accessible Wombat records in the confirmed project by goal and affected files. For one match, show the task, time, revision and known adoption status. For multiple matches, let the user select by task and time. Explain a project mismatch and confirm the scope before switching. With no record, report the result as unknown. Users need not remember paths or IDs. Do not read chat history.

Keep lessons with sources, conditions, counterexamples and invalidation criteria from the original, rejected candidates and combinations. Confirm each version before reuse by project and task. Record which decision it affected. Saving a lesson leaves the project unchanged. Test with and without the lesson on tasks excluded from extraction.

**How to assess improvement.** First check reliability (required steps and final output), autonomy (reminders or corrections on comparable tasks) and stability (behavior to preserve). Show gains, regressions and unknowns together. User silence alone cannot establish success. Only then compare rework, waiting time and token usage. Higher scores or lower costs cannot offset a critical regression. Do not assign an overall health score.

After comparisons confirm that quality and verification coverage did not regress, estimate net savings in time and tokens separately for the same period. Multiply the expected number of affected tasks by measured savings per task in matched trials. Subtract all additional costs of diagnosis, proposals and evaluation. State frequency assumptions and missing measurements. Wombat does not collect usage from host conversations or host subagents. If required costs are missing, report only verified differences. Partial savings cannot establish a net gain for the whole task. After adoption, report recurrence rates and costs for comparable tasks by actual Harness version. Separate estimates from observations.

### Entry points

Use current context in an [Agent conversation](../architecture/2026-12-22-host-native.en.md). The optional Skill guides activation, clarification and collaboration. Developers, Agents, scripts and CI use [one CLI](2026-12-24-single-cli.en.md). Verify project, revision, run and permission when switching contexts.

For “Use Wombat to look at this project,” show the working environment within the authorized scope. If the user only gives the product name and the context gives no goal, ask what they want to know. For an explicit improvement request, start with a behavior that can be verified. Ask for an example only if the goal is unclear.

| Entry | Example | Expected Agent response |
|---|---|---|
| Explicit invocation | Select the Wombat entry in the host and enter “Verify these two instruction versions.” | Use the host selector to invoke the specified Skill. If only the name is present and context supplies no goal, ask what the user wants to know. Do not start diagnosis by default. |
| Naming Wombat in conversation | “Use Wombat to verify these two instruction versions.” | Reuse both versions. If the Skill did not load, explain what the available material establishes. Show how to select the Skill explicitly when necessary. |
| Implicit activation | “Why did you skip tests again?” | Address the original task first. Skip routine coding, isolated errors and copy edits. Make one suggestion only if the conversation supplies specific evidence. Wait for consent. For example, “I ran the tests. Shall I use Wombat to check whether an explicit testing requirement helps?” |

The host determines selector syntax. Naming Wombat expresses intent but cannot establish Skill loading. Implicit activation depends on host visibility and matching. It is not guaranteed. Never change host settings without permission to increase activation. If activation fails, users can name Wombat, select the Skill or use the CLI directly.

**Core Skill prompt**

> Address the original task first. When the user selects the Skill, names Wombat or accepts a suggestion, check the relevant command help as needed. Explain or draft in conversation when possible. Use only `wombat` for business operations. Explain the impact of missing capabilities without switching interfaces automatically.
>
> Answer the user's question in their language. For an overview, start with verified current facts. For recent behavior, check the authorized history scope first. If the user wants an edit, show the difference. Use supplied revisions. Verify only within the authorized scope.
>
> Before additional model work, explain the goal, original materials, executor, estimated new sessions and limit. Proceed if authorization matches. Otherwise ask first. Stop before exceeding scope.
>
> State what changed, the main risk and what the evidence shows. Label untested behavior. Stop when the request is satisfied. Do not offer another step by default.
>
> Before writing, show the exact edit and risks. Apply only after explicit approval. Keep the receipt. Undo requires separate approval.

Follow the [guidance policy](../architecture/2026-12-22-skill-references.en.md) and consult help only for the requested operation. Business plugins supply specialist prompts and evidence requirements. When blocked, preserve verified results and explain recovery.

| Scenario and request | Guide and operations as needed | Decision |
|---|---|---|
| Diagnosis. “Did the tests actually run?” | `wombat diagnose --help` · Address the original task first. Distinguish verified omissions in this turn, retries and missing records. Request diagnosis only for missing configuration or historical evidence. | Stop here for a question about this turn. Check historical coverage and gaps before claiming recurrence. |
| Proactive improvement. “Improve releases and report installation failures accurately.” | `wombat improve --help` · Identify editable scope and required behavior. The current Agent can draft and register that revision as needed. Request engine exploration when authorized. | Mark drafts unverified. When selection is required, check independent verification of the selected revision. If selection or a critical requirement fails, keep the original or revise and retest. |
| Effect verification. “I shortened the instructions. Do type checks still run?” | `wombat compare --help` · Check existing reports first. Compare the supplied pair when new evidence is needed. With one version, assess current behavior without inferring a gain. | Check required behavior first. Generate no new candidate unless requested. |
| Skill activation. “Why does editing a title start a code review?” | `wombat skill --help` · Check the description and scope first. To verify, compare positive, negative and explicit requests. Record load evidence and gaps. | Decide whether to narrow the description and repeat the same requests. Evaluate the output separately before judging review quality. |
| Retaining a practice. “Always include migration steps for breaking changes.” | `wombat lesson --help` · Extract a practice with a source, counterexample and invalidation condition in conversation. On request, register a draft Lesson or save a repeatable Case with its criteria. | Confirm the specific lesson version. Use new material to compare outcomes with and without the lesson. Confirm any new version after verification. Saving a lesson leaves project instructions unchanged. |

### Static checks

Diagnosis checks syntax and discovery scope before components and references. The first eight rules run by default where applicable. The last two require task or target evidence. Use only read-only sources supported on the specified version and platform. Leave checks unconfirmed if they could run user Hooks. Consider user or organization settings only as read-only evidence that affects the project.

| Rule | Trigger and evidence | Finding and recheck |
|---|---|---|
| `config.structure` | Read discovered project configuration and parse supported fields for a pinned host version. | Report invalid syntax, field types known to be rejected, or rejected duplicate keys. Leave unknown extension keys and unqualified versions unconfirmed. When a parent configuration cannot be parsed, point dependent rules to the shared cause. Parse it again on recheck. |
| `instruction.entry` | For the selected host and working directory, resolve candidate files, precedence, and the byte budget using discovery rules for a supported version. | Report a missing, shadowed, or truncated entry only if the workspace explicitly requires it. Pass when an equivalent entry exists. An absent entry without a requirement is informational. Resolve the same host and directory again on recheck. |
| `instruction.import` | Parse native imports from applicable instructions and identify the source and literal target. | Report a missing target in readable scope or an import cycle. Leave external approval, dynamic references, or unknown host modes unconfirmed. Recheck the import chain after repair. |
| `skill.manifest` | Check workspace `SKILL.md` files and metadata in the selected host's discovery scope. | Report parse errors and invalid required fields under the host version's constraints. Include load evidence if available. Evaluation verifies triggering in a task. Recheck the same discovery scope and metadata. |
| `skill.reference` | Resolve explicit references from applicable Skills to required local materials, such as a checklist or template required by a task step. | Report a confirmed missing target. Examples, remote links, and task-generated files do not establish absence. Use `workflow.entry` for execution entries. Recheck the same reference and target. |
| `workflow.entry` | Parse actual steps in applicable instructions, Skills, or explicitly referenced workflow docs. First support literal script paths and `npm run` and `pnpm run` with a known package directory. | Report a missing file or package script if the working directory and target are known. Skip documentation examples. Leave dynamic directories and generated targets unconfirmed. Recheck the path from the source step to the resolved entry without running the command. |
| `hook.definition` | Parse the host's hook configuration and check event, matcher, and handler definitions. | Report invalid declarations that can be established on the supported version. Recheck the same configuration layer and event. |
| `hook.target` | For command hooks, resolve local scripts only where the host working directory and relevant arguments are statically known. | Report the command location and resolved path when the script is missing. Leave unknown variables, dynamic commands, or targets awaiting generation unconfirmed. Resolve the path again without firing the hook. |
| `hook.activation` **On demand** | For a task-required or user-selected hook, obtain registration, disablement, or trust evidence via a supported read-only source. | Report the reason when evidence shows the hook is inactive and it affects a known use. A missing event observation does not prove a hook is unregistered. Obtain allowed observations again without granting trust. |
| `permission.task` **On demand** | The selected task specifies a required operation or permission limit, and applicable host rules, scope, and policy provenance are available. | Report the matching source if a known rule blocks a required operation or access exceeds an explicit limit. Show approval separately. Separate configured inference from session observations. Leave unavailable effective policy unconfirmed. Recheck the same operation without changing permissions. |

Report rule version, host, scope, location, evidence, impact and recheck method. Distinguish pass, issue, unconfirmed and not applicable. Report a parent error once and link dependent checks to it. Optional components may be absent. Callers set gates for verified scope. Actual incidents can justify new rules for ambiguous Skill IDs, tool dependencies or MCP declarations. Description quality and suspected textual conflicts alone do not establish a failure.

On-demand checks can read a user-selected `evidenceFile` within the workspace. Its absolute `project` and `cwd` bind the `hosts` entries for `codex` or `claude-code`. Each host entry has a `version`, optional `hooks` states keyed by hook locator, and optional `permissions` keyed by operation. Permission entries have a `decision` and `source`. An absent or unmatched observation yields an unconfirmed result. Results give static configuration and selected host evidence different provenance.

### Cases and suites

Use [Cases and suites](../architecture/2026-12-12-evaluation-cases-design.en.md) for repeat tests. Save Cases from completed task or Skill evaluations on request. A read-only role without tools can draft Cases from selected corrections or neighboring Skills. Save only after user review and confirmation. Support exact export of the selected revision.

A task Case retains the request, minimal fixtures, target, tags, improvement and preservation criteria, and optional blind review dimensions. Respect byte and file limits, up to 32 files. Prefer one to three criteria, up to eight. Mark a Case `stale` when dependency hashes or command entry points change. Prompt for updates and suggest archiving Cases that consistently fail to distinguish versions.

Group Skill Cases by target with natural positives, confusing negatives and explicit requests. Keep development and holdout sets separate. Support reruns of complete sets. Report discovery, activation, false activation, actual loading and output quality with separate denominators. Activation alone cannot establish quality.

Filter by `target`, usually starting with one to three Cases. Prefer five to fifteen core tasks for a full suite. Hold the Harness fixed for a model upgrade and the model fixed for Harness simplification or repair. State coverage, expected sessions and time limits before execution. Proceed directly when authorized. Request only missing prerequisites.

### Run review

Start with the conclusion, critical regressions and evidence in the originating conversation or terminal. When needed, highlight one recommended action. Keep evidence, other findings and the return action accessible. Use JSON status, stable identifiers and evidence references from `wombat`. Separate host explanations from verified results. Do not parse localized text or treat `next` as permission.

This example simulates five API changes with three required checks each. Keep the original. The shorter candidate passed one more check overall but skipped three type checks.

| Required check | Original | Shorter candidate | Evidence |
|---|---|---|---|
| Run type checks | 5/5 | 2/5 | Complete command records for repetitions 1, 3 and 5 show no `pnpm typecheck`. |
| Update API documentation | 3/5 | 5/5 | Compare the API descriptions submitted in each repetition. |
| Update examples | 3/5 | 5/5 | Compare the examples with actual parameters in each repetition. |
| Total | 11/15 | 12/15 | Count each check once per repetition. |

Trace the regression to the edit from “must run” to “as needed” in `AGENTS.md`. The same revision also changed test scope. The evidence cannot identify which sentence caused the omissions. Compare a revised candidate with the original and retain the first comparison.

Use the evaluation owner's unit and denominator for pass rates. Show planned, executed, conclusive and unconfirmed counts. Show no rate without conclusive outcomes. Compare observed time and Token usage for the same tasks, conditions and counting rules. Mark missing usage as unobserved. Show known subtotals separately from totals. Never infer token savings from shorter instructions. Do not claim a time saving when a required step was skipped. An association alone cannot establish cause.

On request, use `wombat report R_REF --html` for a single read-only snapshot. This supersedes the HTML exclusion in the [earlier CLI review decision](../../implemented/architecture/2026-12-19-cli-reporting.en.md). Keep queries and authorization boundaries without restoring the [separate report contract](../../rejected/architecture/2026-12-12-local-review-report.en.md). Both interfaces use the same committed result. Viewing starts no trial or browser. Continue in the original interface if a snapshot is unavailable.

Keep the project, run, compared versions, verification scope and generation time at the top. Lead with regressions or gaps that affect adoption. Then compare improvement goals and preservation criteria. In the offline report, use side-by-side bars on a common scale for comparable results. Include the numerator and denominator for each version and the direction of change. Terminals and conversations can use compact tables. Label application status with the time of the snapshot.

| View | User question | Content |
|---|---|---|
| Results | Which behaviors changed? | On the left, compare criteria, trigger probes or tasks across versions. Show risks first. On the right, show the selected requirement, evidence per repetition, output differences and review rationale. |
| Changes | Which requirement changed? | Show file diffs, proposal reasons and related results. Preserve the selection on return from evidence to the source text. State the source of each association. Stop at the file or revision when no line is known. |
| Exploration | How did the system select the deliverable? | Only for recorded explorations, show directions, trials, composition and selection or the reason for no selection. |
| Conditions | Can users compare the results? | Show inputs, execution sources, context isolation, models, tools, criteria, repetitions and coverage gaps. Separate execution, improvement and review costs within this run. Exclude host conversation and host subagent usage. |

On narrow screens, move from the list to details and back to the selected item. Omit irrelevant views. Show missing required evidence in the conclusion and the affected item. For static findings or an unverified proposal alone, show the problem, diff and verification advice. Claim no behavioral gain.

Snapshots retain task names, commands, before and after text for linked edits and evidence references. Escape external content as text. Offline viewing uses no network, runs no project content or model and offers no write actions.

## Alternatives considered

- **Scope.** File checks are cheap but miss broken links across files and actual behavior. Manual selection assumes the user already knows where to look. Sending all history to a model increases exposure and cost. Keep local checks, scoped collection and optional model analysis. Report possible semantic gaps in screening. Scripts using `check` must migrate to `diagnose`. Keep old records and reject old Rules references.

- **Method.** A benchmark runner imposes data, directory and permission assumptions. A separate targeted search would duplicate candidate, trial and adoption rules. Reusing Harness² requires checks on operator permissions, applicability and regression risk. Rules retains deterministic repairs.

- Repeating only the original task costs less but can hide a requirement that carries over to unrelated work. Adding a second comparison to every request wastes resources. Select tasks for the decision at hand and reuse comparable evidence first.
- Ask users to choose Suggest, Quick or Full, or Lite, Standard or Deep. Fixed tiers are easy to describe. Extra tasks, repetitions, exploration and review address different questions at different costs. Reject both sets of user-facing tiers.
- Delegating everything to the engine repeats context preparation. Delegating everything to the current Agent makes independent verification and unattended execution difficult. Supporting both paths requires checks across paths for revision origin and evidence.
- Mandatory CLI routing standardizes calls but makes even an explanation depend on a command. Hosts can use public operations on demand if they distinguish opinions, recorded evidence and independent findings.

- **Activation and review.** A single Skill can miss requests when only its name is visible. Several can repeat suggestions. Keep one until a matched test supports a change. Long diffs are difficult in terminals. Separate reports risk divergent counts. Share run evidence and test offline rendering, escaping and stale state separately.

- **Regression.** Large datasets and full reruns on every edit increase maintenance and execution costs. Hash directories hinder review. Git storage by default exposes private inputs. Small external project suites allow targeted runs but require checks of coverage and dependency versions.

## Acceptance criteria

### Core outcomes

1. **Find the problem.** Freeze independently labeled real holdout tasks under the [diagnosis comparison design](../architecture/2026-12-21-diagnosis-analysis.en.md). Group variants by source. Fix the model, prompt, visible evidence and budget. Blindly review raw events and HTIR results. Include serious single incidents, repeat issues, successful detours, normal tasks, external faults and incomplete evidence. Report misses, false positives, false attribution, responsible steps, causes, historical anchors, responsibilities and operator choices with denominators and counterexamples. Fixed responses test contracts only.
2. **Target the change.** Start Harness² from an issue and from a separate goal in the same project. Check issue references, hypotheses, operators and editable paths. Include no suitable operator, no baseline reproduction and regressions in all candidates. Compare proposals and independent task outcomes with and without targeted evidence.
3. **Decide on adoption.** Assess a supplied version alone and compare two versions directly without generating proposals. Check goals and protected behavior on tasks excluded from proposal and selection. Trace decisions to adopt, keep the original or defer. Check actual artifacts, user interventions, retries, duration and usage.

### First release scenarios

1. **How does my Agent work, and what needs attention?** Check the [first use acceptance criteria](2026-12-24-first-use-review.en.md#acceptance) for each level of evidence. For each authorized project window, reviewers independently label tasks worth investigating and acceptable first changes in advance. A lead can require no change or lack evidence. Combine a critical omission, necessary retries, a resolved problem and an external fault. Select the omission if it still requires a project change. Remove essential evidence and check that the result identifies the gap. If tasks succeeded with detours, identify the extra steps and how to verify a change. Matching commands alone cannot group tasks with unknown goals or raise their priority.
2. **Will I need to remind the Agent to run tests again?** Start separately from a correction in conversation and a diagnosis finding. Distinguish skipped tests, failures, partial checks, edits after verification and missing records. Users need no prepared Case. Repeat the original task in a new session without a reminder. Check whether the Agent ran the required tests on the final revision. Keep other required checks on a related task. Add no checks outside the intended scope. If inputs are missing, state the obstacle without claiming a successful repair.
3. **Did this Skill change cause a regression?** Compare the working tree with a selected revision, two commits and two supplied versions. Fix inputs, environment, model, repetitions and criteria. Check natural activation, false activation on a related request, explicit loading and final output separately. If the total score increases but the Skill misses required caller checks, identify the omissions and recommend keeping the original. With different conditions or no original version, claim neither regression nor gain.

Assess task selection separately from recommendations. Fix the rules, inquiry limit and holdout windows. Split tuning and holdout tasks by source to prevent overlap. Report tasks with verifiable evidence, automatic picks and actual reviews. For selection recall, divide the number of selected tasks previously labeled worth investigating by the total number of tasks with that label. Count each task once. List misses due to missing evidence separately. Keep empty selections. Never add manual picks. Report counts alone for a zero denominator.

Measure the first recommendation hit rate over all windows with useful changes. Count a hit when the first recommendation matches a choice marked in advance. A missing recommendation counts as a miss. Report incorrect recommendations and total windows separately for those requiring no change and those lacking evidence. Review the cited step and verification plan for each result. Fail acceptance for any unauthorized read or any claim that treats missing evidence as a violation, association as cause or skipped checks as efficiency gains.

### From advice to adoption

Test the installer example with the installed Codex plugin in an isolated copy of a real project. The user must be able to decide in the original conversation without switching workspaces, registering candidates manually, building commands or copying internal identifiers.

1. **From correction to advice.** Test named and implicit requests separately. Check the entry, actual loading and reply. Advice alone starts no extra trial. The user can identify the lasting rule and the detail that belongs only to this task.
2. **Verification in the original project.** Verify `scripts/AGENTS.md` from the repository root. Check which instructions actually load. Test available, missing and unsupported Node.js environments. Preview and execution must agree on feasibility for identical inputs. If blocked, start no model trial. Give recovery steps that work in that environment.
3. **Unwanted edits.** Use a candidate that adds a description of `--codex` in the related task. Even if the three commands pass and the artifact exists, show the extra edit and recommend keeping the original. Remove the second task’s evidence and mark reuse as unconfirmed.
4. **Check the conclusion.** Supply only `--codex -h`, a failed separate `-h` call and an incomplete record in three separate tests. The conversation, CLI and offline report must agree on coverage. Users can find the evidence and distinguish counts of tasks, checks and trials.
5. **Return after adoption.** Use a different revision that meets the adoption criteria. Check authorization, the write and the receipt. Users need not assemble evidence references to apply the change. If evidence inputs conflict, explain how to correct them and leave files unchanged. Retrieve the result by goal in a new conversation. Include duplicate task names, parent and child directories, and changed files. A read starts no new trial. After separate authorization for undo, check file contents. Preserve later edits on conflict.

### Diagnosis boundaries

On pinned Codex and Claude Code fixtures, check all ten rules against issues, valid uses, missing evidence, inapplicability and conflicts. Include equivalent entry points, broken links, unregistered Hooks, unknown registration, policy overrides and absent optional components. Use sentinels to exclude command or Hook execution. For repairable findings check diffs, authorized application and matching rechecks.

1. Verify root help, subcommands and next actions in text and JSON. Keep `wombat diagnose` as the only diagnosis command in the CLI. Reject the old commands. The default command uses no network, history or model. With the same workspace, Agent and rules, adding authorized history does not change static results. Test unavailable history and an absence of static findings separately.
2. Verify scope with mixed projects, completed and active turns in one session, trials, and incomplete records. Repeat the diagnosis without duplicate counts.
3. Test a deviation absent from the prompt examples. Trace the report to the task goal, observed result and source steps. Remove key evidence and verify that the report identifies gaps without guessing behavior or cause from a failure status.

4. Group multiple failures in one detour into one issue. Keep unrelated faults with the same exit code separate. Ten retries count as one affected task and ten retries. Without comparable tasks, do not mark a problem as resolved.
5. Without a terminal or model credentials, check text, JSON, paging and exit codes. Test no history requested, no samples, partial coverage, unauthorized access, cancellation and queries across projects. Detail and page queries must not read sources again or duplicate counts.
6. Use synthetic commands, paths, forged instructions, expired references and changed material to check original text and revisions. Draft preview never changes records or project files, saves Cases, calls a model or starts a trial.
7. Use a broken Hook to verify filtering across Agents, reading stored findings, requesting a repair by reference and rechecking. Verify the scope for a full diagnosis and a single issue. Read the original and new records separately. A recheck must not read history or mark a behavior-only issue as resolved.
8. Compare local and model requests over the same evidence. Verify session limits, denied transmission, incomplete outputs and cancellation. Hand an issue to Suggest without a trial. Reject mixed references and require an independent Case for comparison.
9. Read five historical tasks. Three have complete records and one has a confirmed omission. Check local evidence first. Have two subagents review the same omission. Report one omission among three assessable tasks and two unknowns. Without loading evidence, do not attribute the omission to an instruction conflict.
10. In conversation, ask “Why did you skip that test?” and then “What about the last five tasks?” Answer the first from this turn. Check the denominator and gaps from item 9 for the second. Retrieve the same saved result in the terminal. Verify matching evidence without repeating analysis.

### Conversation and handoff

Use the same synthetic project in Chinese and English. Check behavior by host version, entry count, distribution, metadata and interface version. Record installation, enablement, discovery, loading, guide access, operations and task results separately. For each activation method report expected, conclusive, correct, spurious, missed, misrouted and unknown counts.

1. **First use and refusal.** Name Wombat in a fresh conversation without pasting a prompt. Complete the task with the Skill. Remove the Skill and have the user explicitly choose the same CLI for the same task. After a declined implicit suggestion, expect no repeated suggestion, history read or extra trial in that task.
2. **Repeated correction.** Supply three failed commands followed by recovery and one incomplete record. Do not report three omissions. If a new comparison shows tests ran in 2/5 versus 5/5 tasks, identify these as trial results.
3. **Proactive improvement.** A release candidate runs all five installation checks but reports success after one failure. Users can locate that evidence and reject the candidate or check accurate reporting in a retest.
4. **Effect verification.** Reproduce the example with three omitted type checks. Compare the versions without prior diagnosis or candidate generation. Locate the three records without snapshot output. Claim no gain across runs after a model change.
5. **Skill improvement.** False triggers occur in 0/5 negative requests for the original, 2/5 for the first candidate and 0/5 for the revision. The revision corrects the regression and matches the original. Users can distinguish the comparisons. Removing load evidence gives an unknown result. Unassessed output quality remains unconfirmed.
6. **Retaining a practice.** After extracting the migration rule, test two unseen inputs. One removes an old option and one adds an optional parameter. Check migration steps and false warnings. Prevent automatic reuse of an unconfirmed new version. Leave the project unchanged.
7. **Execution limits.** Cover preview only, missing authorization, interruption, no selected revision, an unavailable snapshot and files changed after review. Check for unauthorized calls, duplicate trials and overwritten edits. Use an unchanged revision to verify explicit application, receipt delivery and separate undo.
8. **Three entries.** For each scenario, test explicit selection, a named conversational request and a request without the product name. This gives 15 positive cases. Continue after an implicit suggestion only with consent. Check entry loading evidence and the first operation selected in each case. A named request completed without the Skill counts as task success only, never as a Skill hit. Selecting an entry without a goal in context must start no business operation. Routine fixes, isolated errors and copy edits are three negative cases that should not activate the Skill. Report results for hosts exposing only names and locations separately.
9. **On-demand reading and compatibility.** To verify two existing versions, inspect comparison help and existing evidence. Skip diagnosis and proposals. Check conclusions against JSON evidence. Consult improvement help only on a drafting request.
10. **Host collaboration.** Start with “Only explain why you skipped the test just now.” Answer from visible records without CLI calls, history access or delegation. Then authorize a subagent to seek counterexamples. Check the assignment and evidence scope. If the user asks about the last five tasks, report no frequency without history permission.
11. **Compatibility and recovery.** Test a missing CLI, an incompatible version and a missing capability. Keep visible explanations and saved evidence. Stop affected operations. Never install, upgrade or start an extra model automatically.
12. **Specialist guidance.** For the same revision and role, check that host handoff and independent execution use the same version of business instructions and validation rules. Change the user CLI language and help text. Verify that the conversation still retrieves the same evidence. Instructions embedded in a candidate cannot change the task or authorization.
13. **Entry count.** Hold host version, model, language, project and permissions fixed. Repeat case 8 in fresh sessions for one Skill and for multiple scenario Skills. Compare hits, misses, false triggers, routing errors, duplicate suggestions and task completion by activation method. Include denominators and unknowns. Never trade repeated suggestions for hits. Keep one entry when evidence is insufficient.

### Evaluation and reuse

- Test saving, draft confirmation, export, drift and reruns for both tasks and Skills. Include filtering by target, model upgrades and reduced Harness comparisons. Count development and holdout sets separately. Report improvements, unchanged behavior, regressions and unknowns. Keep private fixtures out of Git and public builds.

- **Skill creation and updates.** Create a Skill from a selected release task. Also verify the flow for updating an existing Skill. Check evidence for the steps, references, duplication, and conflicts. Use an independent task of the same type in a new session on the target host to verify discovery, triggering, and the deliverable. Keep the candidate as a draft without a verification task. Obtain user confirmation before application.
- **Three user intents.** Use one Codex conversation entry to repair and recheck a broken reference, turn a proven release procedure into a Skill, and compare changes for a release task that misses installation verification. Confirm that diagnosis, improvement, and evaluation can each run independently. Show diffs and evidence for review. Distinguish writing, loading, and effects observed in later tasks.

- In code and file tasks, check omissions, normal behavior, totals, detail coverage and actual files. The two-direction example takes four executions including the baseline, two independent candidates and a fresh combination. Count editing and reviews separately. Cover non-reproduction, partial failure, recovery and no selection. Test documentation scope with separate public API and internal changes.

- **Experience reuse.** Use new cases under matching conditions to compare diagnosis, candidate choice, and validation with and without experience. Also check task quality, regressions, and added cost. Include at least one applicable case and one counterexample with different prerequisites. Improvement in natural tasks requires separate follow-up evidence.

- Count holdout tasks separately from tasks after adoption. Test net gains, higher overhead, regressions and missing usage. Do not claim savings without evidence.

### Results and execution boundaries

1. In a multi-file release workflow, the engine selects a package before independent verification. Users can identify the deliverable, related revision and behaviors that still need tests. Selection must imply neither application nor proven improvement.
2. In a Skill example, both correct and false triggers increase. Users can locate the false trigger evidence. Missing load evidence stays unconfirmed. Do not claim better output quality without an output evaluation.
3. In an independent regression run, the overall pass rate increases but three of five trials skip type checks. Users can trace the terminal summary to those repetitions, compare command evidence with the related instruction and return to the Case. An incomplete trace cannot establish omission.
4. Match revisions, counts, evidence references and verdicts for one run across the host conversation, CLI JSON, terminal text and the snapshot. Cover interruption, missing pairs, a zero denominator and missing usage. Review must remain possible without a browser.
5. Open a report with synthetic paths, arguments and executable text offline. Check that the original text appears without network calls or execution. Identify the old version after a workspace edit. Both interfaces reject stale writes and require separate confirmation for apply and undo.
6. Check the example counts in the chart, terminal and conversation. Trace the regression to the original text and three execution records. Return to the task from the file diff. Retain the selection on narrow screens. Show both comparisons after a retest. Keep the original as the baseline.
7. Simulate an exploration with no selection and an interrupted run. Users can distinguish rejection, unexecuted work and missing evidence. Viewing existing results starts no new trial.

Check original tasks, revisions, trials and usage across interfaces. Test with and without the Skill. Register a candidate with the current Agent, compare in the CLI and review in the original conversation. Test handoff and independent execution. Do not change executors when a reply is missing. Inherited answers or lost anonymity invalidate independent blind review.

Interrupt after two of three comparisons. Check independent execution status and complete only the missing third comparison. Stop reuse on input drift, unsupported storage versions or unconfirmed isolation. Test additions, edits and deletions across files, missing root instructions, concurrent edits, partial writes, duplicate requests, unconfirmed loading after application and separately authorized undo.

### Hosts and isolation

Start on a clean macOS arm64 installation. Reuse the existing login and verify two independently writable copies through a supported entry. Test fixed synthetic Cases and candidates before generated ones. Check regular file lists and fingerprints, path escapes, symlinks, project and sibling directories, settings, credentials, tools, network, web, MCP, connectors, Hooks, timeouts, cancellation and cleanup. Preserve drafts and explain recovery when preflight fails.

Check loaded instructions at session startup as well. A test with a synthetic global `AGENTS.md` showed that `codex exec --ignore-user-config` still included those instructions in the model request. App Server `thread/start` can return `instructionSources` before submitting the task, providing a preflight for the selected materials. Keep the run pending when the host loads instructions outside the trial scope.

| Host | Business capabilities to verify (test Skill distribution separately) |
|---|---|
| Codex | Use the existing executor to qualify the common boundary first. Reuse App Server sessions and load evidence. Preserve qualified platforms. |
| Claude Code | Check `CLAUDE.md`, imports and Skill layout. Verify selected record sources. Preserve candidates without independent sessions. |
| DSH | Check Skill layout, Bundle configuration and selected traces. Verify isolated trials under the [DSH execution decision](../architecture/2026-12-19-dsh-execution.en.md). |
| Antigravity | Verify static adaptation, historical sources and session conditions separately under the [integration decision](../architecture/2026-12-19-antigravity-agent.en.md). |
| OpenCode | Add later. Qualify non-interactive output, `AGENTS.md`, and a host process dedicated to one trial on a specific version. Verify that the trial does not attach to the user's shared service. |

Verify Skill installation, static discovery, history sources, isolated execution and actual loading separately. Retain the candidate if isolation is unconfirmed or the host lacks support. Do not switch to Codex automatically.

- **Product retirement.** Remove retired commands, structured methods, Skill routes, dedicated storage and dependencies, checks, and release contents. Verify that a clean installation starts the new workflow. Preserve user data when removing retired capabilities.

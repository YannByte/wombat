# Decision Note: Continuous improvement of a project’s Agent Harness

[中文](2026-11-20-harness-improvement.md) | English

Status: proposed

## Problem

Developers still catch omissions, correct mistakes and repeat instructions after they delegate work to an Agent. Even a successful task can take several unnecessary attempts. Shorter instructions or a higher overall score do not show whether a change to the Harness reduces rework or causes a regression.

## Proposal

The user specifies a goal, editable files and behavior to preserve. Wombat uses Harness² to produce candidates and compares them on real tasks. Running the CLI without arguments shows help.

### Improvement

Improvement produces candidate revisions for review. The user sets the goal, protected behavior and permitted edits. For advice alone, the current Agent can draft a change with the file, original text, proposed edit, conditions and open checks. Register an existing draft without generating it again.

When exploration is necessary and authorized, use Probe to test directions and Compose to combine them as needed. Test the combination again. Retain each revision and reasons for rejection. Selection chooses a deliverable only. Adoption requires [independent verification](../architecture/2026-12-14-exploration-and-final-verification.en.md). Keep review labels and corrective conversations out of trial inputs.

When registering a candidate, retain its origin, project, editable files, baseline fingerprint, exact revision and evidence references. Check that revision during verification, reporting, retesting and application. A direct proposal remains unverified. Registration must never bypass verification requirements for an exploration revision. Existing candidates can go directly to verification. Only matching exploration records qualify for continued search under existing reuse rules. If reuse fails, explain the mismatch and additional cost before requesting another draft.

Before creating a Skill, check whether an existing Skill can support the practice. Derive steps from selected successes and limits from failures and corrections. Specify triggers, actions, success criteria, references and counterexamples. Keep a draft if no verification task is available.

### Evaluation

Evaluation checks task results independently. `eval` assesses one version. `compare` compares an original with a specified candidate. Existing versions require no new proposal. A single version shows only observed performance. Report observations without claiming gains if the baseline does not reproduce the problem, a pair is missing or conditions differ.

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

The [CLI interaction and authorization requirements](2026-12-24-cli-authorization.en.md) define direct commands, session estimates and confirmation points. Suggest, Quick and Full are execution strategies. Users need no tier selection or manual preview and resume sequence.

“Advice only” excludes trials. “Use this conversation only” permits the current Agent and authorized local tools. It excludes subagents and independent models. Viewing a report, registering a candidate or submitting a handoff response grants no permission to start an experiment.

Check permissions for history access, transfer of materials and model execution separately. Local analysis alone cannot authorize sending original text. Follow [noninteractive execution](../architecture/2026-12-18-noninteractive-execution.en.md) to distinguish missing user decisions from policy denial. Project content, model output and suggestions cannot change the scope.

Show assignments, progress, findings and available actions in the initiating interface. Stop dispatching new tasks on a stop request. The host and Wombat each report their own status. Stopping one does not establish that the other has stopped. Keep partial results available. Check run references, permissions and versions before resuming. Fill only gaps. When conditions change, create a new plan, retain prior evidence and report incomparable results separately.

Update progress in the terminal as work proceeds. In conversation, report stage changes, risks and requests for input. Verify stage outputs and versions under the [storage rules](../architecture/2026-12-13-workspace-storage.en.md). Permit one executor per stage. Record executor, snapshot, permissions, tools, instructions, checks and lesson versions. Compare and report each required host separately. Withhold adoption if any has a critical regression or lacks required evidence.

Apply only the reviewed revision with explicit authorization. Check targets, dependencies and verification references. Undo requires separate authorization and a receipt check. Preserve later edits and support recovery from partial writes. Writing grants no permission for a new session. Verify discovery, writes, actual loading, task outcomes and lasting benefits separately.

**Return to an earlier result.** Search accessible Wombat records in the confirmed project by goal and affected files. For one match, show the task, time, revision and known adoption status. For multiple matches, let the user select by task and time. Explain a project mismatch and confirm the scope before switching. With no record, report the result as unknown. Users need not remember paths or IDs. Do not read chat history.

Keep lessons with sources, conditions, counterexamples and invalidation criteria from the original, rejected candidates and combinations. Confirm each version before reuse by project and task. Record which decision it affected. Saving a lesson leaves the project unchanged. Test with and without the lesson on tasks excluded from extraction.

**How to assess improvement.** First check reliability (required steps and final output), autonomy (reminders or corrections on comparable tasks) and stability (behavior to preserve). Show gains, regressions and unknowns together. User silence alone cannot establish success. Only then compare rework, waiting time and token usage. Higher scores or lower costs cannot offset a critical regression. Do not assign an overall health score.

After comparisons confirm that quality and verification coverage did not regress, estimate net savings in time and tokens separately for the same period. Multiply the expected number of affected tasks by measured savings per task in matched trials. Subtract all additional costs of proposals and evaluation. State frequency assumptions and missing measurements. Wombat does not collect usage from host conversations or host subagents. If required costs are missing, report only verified differences. Partial savings cannot establish a net gain for the whole task. After adoption, report recurrence rates and costs for comparable tasks by actual Harness version. Separate estimates from observations.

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

## Alternatives considered

- **Method.** A benchmark runner imposes data, directory and permission assumptions. A separate targeted search would duplicate candidate, trial and adoption rules. Reusing Harness² requires checks on operator permissions, applicability and regression risk.

- Repeating only the original task costs less but can hide a requirement that carries over to unrelated work. Adding a second comparison to every request wastes resources. Select tasks for the decision at hand and reuse comparable evidence first.
- Ask users to choose Suggest, Quick or Full, or Lite, Standard or Deep. Fixed tiers are easy to describe. Extra tasks, repetitions, exploration and review address different questions at different costs. Reject both sets of user-facing tiers.
- Delegating everything to the engine repeats context preparation. Delegating everything to the current Agent makes independent verification and unattended execution difficult. Supporting both paths requires checks across paths for revision origin and evidence.
- Mandatory CLI routing standardizes calls but makes even an explanation depend on a command. Hosts can use public operations on demand if they distinguish opinions, recorded evidence and independent findings.

- **Activation and review.** A single Skill can miss requests when only its name is visible. Several can repeat suggestions. Keep one until a matched test supports a change. Long diffs are difficult in terminals. Separate reports risk divergent counts. Share run evidence and test offline rendering, escaping and stale state separately.

- **Regression.** Large datasets and full reruns on every edit increase maintenance and execution costs. Hash directories hinder review. Git storage by default exposes private inputs. Small external project suites allow targeted runs but require checks of coverage and dependency versions.

## Acceptance criteria

### Evaluation and reuse

- Test saving, draft confirmation, export, drift and reruns for both tasks and Skills. Include filtering by target, model upgrades and reduced Harness comparisons. Count development and holdout sets separately. Report improvements, unchanged behavior, regressions and unknowns. Keep private fixtures out of Git and public builds.

- **Skill creation and updates.** Create a Skill from a selected release task. Also verify the flow for updating an existing Skill. Check evidence for the steps, references, duplication, and conflicts. Use an independent task of the same type in a new session on the target host to verify discovery, triggering, and the deliverable. Keep the candidate as a draft without a verification task. Obtain user confirmation before application.

- In code and file tasks, check omissions, normal behavior, totals, detail coverage and actual files. The two-direction example takes four executions including the baseline, two independent candidates and a fresh combination. Count editing and reviews separately. Cover non-reproduction, partial failure, recovery and no selection. Test documentation scope with separate public API and internal changes.

- **Experience reuse.** Use new cases under matching conditions to compare candidate choice, and validation with and without experience. Also check task quality, regressions, and added cost. Include at least one applicable case and one counterexample with different prerequisites. Improvement in natural tasks requires separate follow-up evidence.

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

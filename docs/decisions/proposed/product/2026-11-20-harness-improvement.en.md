# Decision Note: Harness improvement implementation plan

[中文](2026-11-20-harness-improvement.md) | English

Status: proposed

## Problem

Wombat can already compare project instructions with Codex, but still lacks basic workspace checks across multiple Agents. Rule checks can identify broken references and unusable entry points directly, while determining whether a change improves task behavior requires matched trials, actual deliverables, and regression checks. Users need to review, apply, and undo changes and reuse verified lessons in later tasks.

## Proposal

Wombat enables recursive self-improvement (RSI) of the current workspace Harness. Users can start with diagnosis, improvement, or evaluation. All three share relevant files, tasks, and verification evidence.

Remove standalone token and cost analysis, price updates, account allowance tracking, budget alerts, general history and work reports, project diagnosis, and local artifact cleanup. Use selected history excerpts and relevant configuration only as inputs to the improvement case. Keep usage and duration for the current trial. Keep installation, updates, startup troubleshooting, and structured interfaces for the improvement workflow.

The later [Harness diagnosis proposal](2026-12-21-harness-diagnosis.en.md) includes static checks in `wombat diagnose`. It permits discovery of recurring opportunities in authorized history for the current workspace. General project diagnosis and billing reconciliation remain out of scope.

See the [workspace Harness RSI application architecture](../architecture/2026-12-09-harness-rsi-application-architecture.en.md) for processes, module boundaries, and the shared change path.

Users verify individual changes in their projects with [workspace Cases and Suites](2026-12-12-evaluation-cases.en.md).

### Product form and entry

Users can ask for an explanation, request an edit or verify an existing version. Stop when the request is satisfied. The [product decision](2026-12-22-goal-driven-improvement.en.md) replaces the five-scenario classification and default shared host for all drafting and execution. The [conversation requirements](2026-12-22-agent-conversation.en.md) define the Skill prompt. [CLI and Host Native](../architecture/2026-12-22-host-native.en.md) share project records and evidence. Under the [separate CLI decision](../architecture/2026-12-22-native-cli.en.md), the current Agent organizes work in conversation. The user CLI organizes terminal and CI work. Business plugins own the methods for diagnosis, improvement and evaluation.

### How diagnosis, improvement and evaluation work together

- For a rule-based finding, show the location and smallest repair diff. Check the repair in an isolated copy. Compare tasks to determine whether omissions or rework decreased.
- For workflow improvements, draft from available material. Authorized exploration can test alternatives, combine them and select a result. Record each revision, trial results and reasons for selection or rejection.
- Evaluate supplied versions directly. Show gains, regressions and gaps by task. On request, save representative tasks as Cases and add them to a Suite. Reuse the criteria and check conditions again for later tests.

Show what changed, which checks passed, and where to inspect the evidence. Write changes only after user confirmation. Show file writes, loading in a new session, and outcomes from later tasks separately. The [dedicated project workspace](../architecture/2026-12-12-wombat-workspace.en.md) stores cases, run progress, and local reports. See [host integration and shared operations](../architecture/2026-12-13-host-operations.en.md) for interface responsibilities and confirmation.

### Capabilities and acceptance scope

1. **Deliver basic checks and rechecks.** Define checks, evidence queries, rechecks, rule applicability, and evidence versions in the TypeScript contracts. Start with TypeScript adapters for Codex, Claude Code, and DSH that discover workspace files and supply supported read-only observations. Return findings and proposed diffs through the existing structured CLI entry. Verify the initial scope below against a working project, a broken verification reference, and a repair followed by a recheck under the original conditions. Preserve the existing Codex trial flow.
2. **Deliver Skill creation and updates.** Create or update one Skill from a task the user selects in Codex. Use the same release scenario to exercise basic checks, Skill creation, and the existing Codex comparison trial.
3. **Separate host capabilities.** Keep native startup and load evidence in the corresponding Agent plugin. Verify Native integration, static checks, history and each session capability separately. Support for one capability cannot establish the others.
4. **Expand coverage around workspace tasks.** Use observed problems to add rules and components. Qualify additional hosts such as OpenCode by version and platform. Report verification results separately for each host. Deliver multi-file changes and experience reuse under their subsequent acceptance criteria.

### Basic workspace checks

Run read-only checks for the selected host in the current workspace. Show findings with evidence and repair diffs for review. The [basic workspace Harness checks and rule catalog](2026-12-09-workspace-harness-checks.en.md) owns the rules, diagnostic limits, and acceptance criteria. Use controlled trials when an effect needs task execution.

### Skill creation and updates

Keep task evidence, reusable lessons, and runtime Skills separate. In the first release, the user selects task material. Successful deliverables show which steps worked. Failures and corrections show limits. Keep source material under the existing privacy rules. Ordinary tasks use approved Skills. Skill creation and updates read relevant lessons on demand.

Check whether an existing Skill can capture the procedure, then propose one addition or update. Specify the trigger, steps, success conditions, and required references. Link to task evidence, applicable conditions, and known counterexamples. Show the diff and verification method for review. Keep the candidate as a draft when a verification task is unavailable. Verify discovery, triggering, and the actual deliverable in a new session on the target host with an independent task of the same type. After it passes, the user can confirm application. A controlled trial is required to demonstrate a behavior improvement.

### Advanced improvement: compare changes on a task

1. **Prepare the test case.** Accept a task directly or extract the necessary materials from a selected previous task. Copy the task request, selected materials, current configuration, and authorized uncommitted changes to a private snapshot. Record the file inventory and content fingerprints. Fix the model, reasoning settings, tool permissions, runtime, and acceptance conditions. Reproduce historical configuration only with version evidence. If the user selects current materials, identify the current case in the result.
2. **Qualify the runner first.** Start two independent ephemeral sessions in local Codex using a synthetic task. A host process creates a separate writable directory from the same snapshot for each run, generates a temporary permission profile, and prepares the tools. Allow access to the run's inputs, tools, and outputs. Isolate the original project, other runs, and user configuration and credentials. Control command networking, web, MCP, connectors, and hooks separately. The Codex host manages its model connection. On macOS arm64, first qualify the installed entry, reuse of the existing sign-in, and host launch path, then qualify each additional platform. Users do not need to write permission settings. If preflight cannot establish the execution boundary, keep the run pending and show the reason.
3. **Compare candidates.** Follow the [improvement loop](../architecture/2026-12-13-harness-improvement-loop.en.md). Start from a baseline. Propose changes using traces and deliverables. Initially, limit changes to project instructions, Skills, and locally verifiable helpers. Each proposal identifies a target behavior and expected evidence. Validate files and references before trials. In the parallel composition case, run two independent candidates in the first round and a new composition in the next. Including the baseline, this case uses four task executions. Count editing and reflection sessions separately. Report failed reproduction, input drift, or insufficient evidence.
4. **Check the results.** Compare the original issue, existing behavior, and deliverable usability one criterion at a time. Use independent checks for fields, amounts, test results, and other directly observable results. The outer process holds the checks and expected values, and the trial submits results for evaluation. For outputs that require judgment, provide a blind comparison and evidence the user can locate. Keep the base output available for comparison. The first code case checks a missed test step and the normal path. The first file case checks aggregation rules, row coverage, and the generated deliverable.
5. **Apply and undo.** Apply an eligible revision only after explicit user authorization. Check target and dependency versions before writing. On conflict, retain the candidate and show the diff that needs review. After writing, recheck the original issue within scope. Apply permission does not authorize a new session. Verify loading in a new session only with the required permission and capability. Otherwise report loading as unconfirmed. Before undo, compare the applied version with the current files and preserve later user edits. Confirm writing, loading, and behavior separately.

### Interfaces and state

Conversations, terminals and scripts query trial status by the same run reference. Planning returns the selected scope, estimated run count, and missing prerequisites. Execution supports start, status, and resume. Cancellation stops only the process tree that the runner owns. Check independent run status separately after the host conversation stops. Apply and undo reference the verified candidate version and original application record. The TypeScript state module owns trial identity, version checks, and durable state. The TypeScript host owns directory preparation, bounded subprocesses, output collection, and cleanup. The caller explains behavioral differences from verifiable evidence and initiates authorized updates.

The first development slice uses a fixed synthetic case and a predefined candidate to qualify execution in the host. The case supplies the task request, a read-only material inventory, base files, a candidate diff, and independent checks. Each run returns a completion status, an artifact inventory, check results, and a failure reason that identifies the affected stage. Copy and collect only regular files within scope. Reject paths outside the boundary and symbolic links. After the runner passes, use candidates generated by Codex and add composition, application, and undo. Integrate the synthetic execution gate with the existing verification entry.

A confirmed trial has a version record that binds the case snapshot, effective Harness, execution settings, check method, and experience version used. A stage completes after artifact validation and state commit. After interruption, reuse only completed stages whose dependencies still match and files remain verifiable. If a result disappears or a workspace changes, record the reason and schedule the affected stages again. Only one concurrent caller may take ownership of the same stage. Apply and undo use expected file versions and retain the information needed to recover a partial write.

Each project keeps its assets, run records, and local reports outside the project under the [workspace storage decision](../architecture/2026-12-13-workspace-storage.en.md). Full traces and deliverables stay in private local storage by default. Authorized improvers can read them on demand. The host sends materials selected for the trial to the model service and records host-reported observed Token usage (input, cached input, output, reasoning, and total) and duration per execution: strictly separate **target task execution usage** (for before-and-after efficiency comparison) from **Wombat orchestration and review overhead** (to show the extra work for this run), mark unreported host counts as unavailable rather than estimating or recording zero, and never maintain pricing tables, currency conversion, or global billing ledgers.

### Existing Codex runner and verification

First test whether the current session can start an independent restricted session. If the outer session's boundary prevents startup, test a supported Codex host launch path, including one user confirmation for launch when required by host policy. Verify the child session's effective permissions on either path. If host policy denies launch or no supported path exists, the installation cannot run trials.

Check loaded instructions at session startup as well. A test with a synthetic global `AGENTS.md` showed that `codex exec --ignore-user-config` still included those instructions in the model request. App Server `thread/start` can return `instructionSources` before submitting the task, providing a preflight for the selected materials. Keep the run pending when the host loads instructions outside the trial scope.

### Support multiple Agent hosts

Keep the caller, candidate editor and task executor roles separate. The plan specifies the executor. Independent runs can use one host for editing and execution with separate sessions and permissions. A direct draft or role handoff does not start a trial. When fresh evidence is required, run authorized formal trials in independent sessions. The interface does not determine the executor. The host delegates to authorized subagents. Wombat schedules only the executors it manages.

The TypeScript domain owns cases, independent checks, comparison rules, phase state, application and undo. Move platform qualification, instruction selection, and load evidence to TypeScript host adapters. Reuse shared trial orchestration, artifact collection, and checks. Each adapter probes its host, discovers workspace instructions and dependencies, starts isolated sessions, normalizes evidence, and verifies loading in a fresh session. CLI discovery shows qualified versions, platforms, and checks. Execution binds the explicitly selected adapter and reports unknown hosts or missing capabilities.

A new plan binds the snapshot, executor and version, model, effective permissions, instruction paths and hashes, independent checks, and run limits. Run all versions in a comparison on the same host and model. Test a shared change separately on each selected host and report each result. The user selects the required hosts. Keep the baseline on regression or when required evidence is missing. Version the plan separately and require a new plan when execution conditions change. Stop and explain the error on unsupported storage formats.

Each host resolves its instruction precedence and imports. Show which hosts use each shared instruction. Record file discovery, observed loading, and behavior changes separately. Mark loading as unconfirmed when reliable source evidence is unavailable, and stop the trial if isolation cannot be established. Command checks require a successful event from the selected session. If the host cannot supply it, a file check can replace it after review of the acceptance conditions and before starting the trial.

| Host | Business capabilities to verify (test Native distribution separately) |
|---|---|
| Codex | Use the existing executor to qualify the common boundary first. Reuse App Server sessions and load evidence. Preserve qualified platforms. |
| Claude Code | Check `CLAUDE.md`, imports and Skill layout. Verify selected record sources. Preserve candidates without independent sessions. |
| DSH | Check Skill layout, Bundle configuration and selected traces. Verify isolated trials under the [DSH execution decision](../architecture/2026-12-19-dsh-execution.en.md). |
| Antigravity | Verify static adaptation, historical sources and session conditions separately under the [integration decision](../architecture/2026-12-19-antigravity-agent.en.md). |
| OpenCode | Add later. Qualify non-interactive output, `AGENTS.md`, and a host process dedicated to one trial on a specific version. Verify that the trial does not attach to the user's shared service. |

Use a synthetic Codex case to verify the baseline, two candidates, composition, application, load check, and undo. Static discovery cannot prove loading or task outcomes.

### Project Harness versions

Use the existing entry to show improvement versions, candidate diffs, deliverables, and load checks. Support addition, modification, and removal of multiple workspace Harness files, including workspaces without a root `AGENTS.md`. Make application and undo recoverable after a partial write. Use later similar tasks to check for recurrence and bind the evidence to the effective configuration version.

### Use experience in later improvements

Reflect on the base run, rejected candidates, and the composed version. Keep only lessons supported by evidence. Each entry records the trigger, effective component or identifiable version, verification method, counterexamples, and invalidation conditions. Retrieve a few applicable entries by project and task conditions to inform what to inspect, what to change, and how to verify it. Record which lesson changed a later decision. Compare effects on held-out tasks with and without experience before updating proposal or verification strategies. Long-lived regression Cases, model-upgrade checks, and Harness pruning comparisons are owned by [lightweight evaluation Case assets and regression suites](2026-12-12-evaluation-cases.en.md).

## Alternatives considered

Basic checks are inexpensive for issues with a deterministic rule, while task behavior still requires controlled comparison for behavior and regression evidence; each verification mode keeps its applicable original conditions. Porting the official benchmark runner would reuse the research flow, but would also bring in benchmark data, runner permissions, and experiment directory conventions. Reusing the stage and evidence boundaries with the installed Codex execution capabilities lets the product control authorized materials, execution settings, and application scope.

Wombat collects evidence on demand and requires authorization for edits. The [host distribution proposal](../architecture/2026-12-22-native-distribution.en.md) preserves the standalone CLI. Acceptance examines whether Agents adopt Harness changes and how those changes affect later tasks. General monitoring, cleanup and usage reconciliation are outside the product scope.

## Acceptance criteria

- **Skill creation and updates.** Create a Skill from a selected release task. Also verify the flow for updating an existing Skill. Check evidence for the steps, references, duplication, and conflicts. Use an independent task of the same type in a new session on the target host to verify discovery, triggering, and the deliverable. Keep the candidate as a draft without a verification task. Obtain user confirmation before application.
- **Three user intents.** Use one Codex conversation entry to repair and recheck a broken reference, turn a proven release procedure into a Skill, and compare changes for a release task that misses installation verification. Confirm that diagnosis, improvement, and evaluation can each run independently. Show diffs and evidence for review. Distinguish writing, loading, and effects observed in later tasks.
- **Multiple hosts.** Cover isolation failures, missing load evidence, version drift and missing artifacts on Codex. Verify static discovery and rechecks on Claude Code and DSH. When DSH meets trial requirements, use the selected executor. If session or isolation capabilities are missing, retain the candidate and report the gap without starting a trial or switching to Codex.
- **Apply permission.** Authorize only the reviewed write. Check the receipt, unconfirmed loading and absence of a new session. Verify actual loading only with separate authorization and available capability.
- **Product retirement.** Remove retired commands, structured methods, Skill routes, dedicated storage and dependencies, checks, and release contents. Verify that a clean installation starts the new workflow. Preserve user data when removing retired capabilities.
- **Runner gate.** On a clean installation of the target platform, start actual Codex sessions from the normal entry, reuse the existing sign-in, and write readable deliverables in both copies. Use synthetic files to verify isolation of data and temporary directories, restrictions on the original project and sibling workspaces, unauthorized tool access, timeouts, cancellation, and cleanup. Preflight reports an actionable error before execution.
- **Task comparison.** Both the code and file cases go from original problem to the four executions of the parallel composition case, candidate comparison, application, load check, and undo. Cover improvement, regression, no reproduction, partial failure, and resume. Check actual deliverables against independent expectations. Input or configuration changes invalidate prior evidence.
- **Version management.** A user can select a version, open the comparison, confirm application, and undo independently. Repeated requests apply the change once. Concurrent edits are preserved. The product distinguishes writing, loading, and observations from later tasks.
- **Experience reuse.** Use new cases under matching conditions to compare diagnosis, candidate choice, and validation with and without experience. Also check task quality, regressions, and added cost. Include at least one applicable case and one counterexample with different prerequisites. Improvement in natural tasks requires separate follow-up evidence.

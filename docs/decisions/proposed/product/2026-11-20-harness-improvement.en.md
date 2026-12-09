# Decision Note: Harness improvement implementation plan

[中文](2026-11-20-harness-improvement.md) | English

Status: proposed

## Problem

Wombat can compare project instructions with Codex today. It still needs basic workspace checks for multiple Agents. Rule checks can identify broken references and unusable entry points directly. To determine whether a change improves task behavior, users need runs under matching conditions, actual deliverables, and regression evidence. Users need to review, apply, and undo changes and reuse verified lessons in later tasks.

## Proposal

Wombat supports recursive self-improvement (RSI) of the current workspace Harness. Users can check configuration, turn task experience into Skills, or verify Harness changes in a controlled trial. Users can start each layer independently. The layers share relevant files, tasks, and verification evidence.

Remove standalone token and cost analysis, price updates, account allowance tracking, budget alerts, general history and work reports, project diagnosis, and local artifact cleanup. Use selected history excerpts and relevant configuration only as inputs to the improvement case. Keep usage and duration for the current trial. Keep installation, updates, startup troubleshooting, and structured interfaces for the improvement workflow.

See the [workspace Harness RSI application architecture](../architecture/2026-12-09-harness-rsi-application-architecture.en.md) for processes, module boundaries, and the shared change path.

### Product form and entry

The first release of this design uses one Codex plugin and one main Skill. Users call `$wombat:wombat` in a conversation for the current workspace and describe what they need. The Skill prepares the operation from the conversation and user-selected materials. The CLI uses structured interfaces to run checks, manage Skill candidates and trials, apply changes, and undo them. The conversation shows a summary, diffs, and links to reports.

| Layer | Trigger and input | User-facing result |
|---|---|---|
| Basic configuration checks | “Check this project” or recheck after a repair. Use the workspace, selected host, and relevant configuration. Include a task when necessary. | Findings with locations and evidence, a minimal repair diff, and a recheck result. |
| Skill creation and updates | “Make the release workflow we just used a Skill.” Use selected tasks, deliverables, and corrections with project conventions and existing Skills. | A diff for review, the source of the lesson, and verification results from a new session. |
| Controlled Harness improvement | “The release task keeps missing installation verification.” Use a reproducible task, current configuration, allowed changes, target behavior, behavior to preserve, checks, and budget. A Skill candidate can also be an input. | A plan and session count before execution. After execution, show deliverables, checks, a diff, a recommendation, and an undo entry. |

Show what changed, which checks passed, and where to inspect the evidence. Write changes only after user confirmation. Show file writes, loading in a new session, and outcomes from later tasks separately. The first release works within a Codex conversation. Evaluate a separate workspace page after users accumulate multiple candidates and trial versions.

### Handoffs between layers

Repair and recheck issues that a rule can establish in the first layer. Check existing entries and references before creating a Skill, and check task dependencies before a trial. The second layer uses a new session to verify that the Skill triggers and completes a representative task. To measure whether it reduces missed steps, rework, or time, send its diff and checks to the third layer for comparison with the baseline. The third layer records why changes were accepted or rejected, with the case, effective version, and results. Later checks, Skill updates, and trials can use the relevant lessons on demand.

### Delivery order

1. **Deliver basic checks and rechecks.** Define the `check` and `recheck` contracts, rule applicability, and evidence versions in the TypeScript contracts. Start with TypeScript adapters for Codex and Claude Code that discover workspace files and supply supported read-only observations. Return findings and proposed diffs through the existing structured CLI entry. Verify the initial scope below against a working project, a broken verification reference, and a repair followed by a recheck under the original conditions. Preserve the existing Codex trial flow.
2. **Deliver Skill creation and updates.** Create or update one Skill from a task the user selects in Codex. Use the same release scenario to exercise basic checks, Skill creation, and the existing Codex comparison trial.
3. **Add a second trial executor.** Separate Codex-specific launch and load evidence from shared orchestration. Re-run the existing Codex case, then verify all four task runs, the file diff, actual loading, and undo on a Claude Code file task. When a host cannot meet the isolation gate, keep its qualified read-only checks and report why trials are unavailable.
4. **Expand coverage around workspace tasks.** Use observed problems to add rules and components. Qualify additional hosts such as OpenCode by version and platform. Report verification results separately for each host. Deliver multi-file changes and experience reuse under their subsequent acceptance criteria.

### Basic workspace checks

Run read-only checks for the selected host in the current workspace. Show findings with evidence and repair diffs for review. The [basic workspace Harness checks and rule catalog](2026-12-09-workspace-harness-checks.en.md) owns the rules, diagnostic limits, and acceptance criteria. Use controlled trials when an effect needs task execution.

### Skill creation and updates

Follow the WikiSkill paper in keeping task evidence, reusable lessons, and runtime Skills separate. In the first release, the user selects task material. Successful deliverables show which steps worked. Failures and corrections show limits. Keep source material under the existing privacy rules. Ordinary tasks use approved Skills. Skill creation and updates read relevant lessons on demand.

Check whether an existing Skill can capture the procedure, then propose one addition or update. Specify the trigger, steps, success conditions, and required references. Link to task evidence, applicable conditions, and known counterexamples. Show the diff and verification method for review. Keep the candidate as a draft when a verification task is unavailable. Verify discovery, triggering, and the actual deliverable in a new session on the target host with an independent task of the same type. After it passes, the user can confirm application. A controlled trial is required to demonstrate a behavior improvement.

### Advanced improvement: compare changes on a task

1. **Prepare the test case.** Accept a task directly or extract the necessary materials from a selected previous task. Copy the task request, selected materials, current configuration, and authorized uncommitted changes to a private snapshot. Record the file inventory and content fingerprints. Fix the model, reasoning settings, tool permissions, runtime, and acceptance conditions. Reproduce historical configuration only with version evidence. If the user selects current materials, identify the current case in the result.
2. **Qualify the runner first.** Start two independent ephemeral sessions in local Codex using a synthetic task. A host process creates a separate writable directory from the same snapshot for each run, generates a temporary permission profile, and prepares the tools. Allow access to the run's inputs, tools, and outputs. Isolate the original project, other runs, and user configuration and credentials. Control command networking, web, MCP, connectors, and hooks separately. The Codex host manages its model connection. On macOS arm64, first qualify the installed entry, reuse of the existing sign-in, and host launch path, then qualify each additional platform. Users do not need to write permission settings. If preflight cannot establish the execution boundary, keep the run pending and show the reason.
3. **Propose, run, and compose.** Run the current base configuration once. Use the actual trajectory and deliverable to propose one workflow candidate and one domain candidate. Limit the first release to project instructions, Skills, and helper scripts that can be checked locally. Each candidate states its target behavior and expected evidence. Validate files and references, then run the candidates separately. Compare both runs with the base, compose the changes supported by evidence, and run the composition again. One full round has four task runs, with separate editing and reflection sessions. Report when the base does not reproduce the issue, inputs drift, or evidence is insufficient.
4. **Check the results.** Compare the original issue, existing behavior, and deliverable usability one criterion at a time. Use independent checks for fields, amounts, test results, and other directly observable results. The outer process holds the checks and expected values, and the trial submits results for evaluation. For outputs that require judgment, provide a blind comparison and evidence the user can locate. Keep the base output available for comparison. The first code case checks a missed test step and the normal path. The first file case checks aggregation rules, row coverage, and the generated deliverable.
5. **Apply and undo.** After the user selects a verified candidate, Codex requests application at project scope. Check target and dependency versions before writing. On conflict, retain the candidate and show the diff that needs review. After writing, recheck the original issue and use a new session to verify that the target configuration loads. Before undo, compare the applied version with the current files and preserve later user edits. Confirm writing, loading, and behavior separately.

### Interfaces and state

Deliver the trial entry through the existing Skill. The CLI and generated non-interactive interface share structured state. Planning returns the selected scope, estimated run count, and missing prerequisites. Execution supports start, status, and resume. Foreground cancellation stops the process tree owned by the runner. Apply and undo reference the verified candidate version and original application record. The TypeScript state module owns trial identity, version checks, and durable state. The TypeScript host owns directory preparation, bounded subprocesses, output collection, and cleanup. Codex edits candidates, judges behavior changes, and initiates authorized project updates.

The first development slice uses a fixed synthetic case and a predefined candidate to qualify execution in the host. The case supplies the task request, a read-only material inventory, base files, a candidate diff, and independent checks. Each run returns a completion status, an artifact inventory, check results, and a failure reason that identifies the affected stage. Copy and collect only regular files within scope. Reject paths outside the boundary and symbolic links. After the runner passes, use candidates generated by Codex and add composition, application, and undo. Integrate the synthetic execution gate with the existing verification entry.

A confirmed trial has a version record that binds the case snapshot, effective Harness, execution settings, check method, and experience version used. A stage completes after artifact validation and state commit. After interruption, reuse only completed stages whose dependencies still match and files remain verifiable. If a result disappears or a workspace changes, record the reason and schedule the affected stages again. Only one concurrent caller may take ownership of the same stage. Apply and undo use expected file versions and retain the information needed to recover a partial write.

Keep trial data separate under the default data directory. Keep original materials, full trajectories, and deliverables in a private local directory for the duration needed by the trial. Users can retain deliverables or clean up the trial. Long-term records keep the necessary versions, results, and provenance. The host sends materials selected for the trial to the model service. Keep observed usage and duration per execution for the current trial budget and comparison.

### Existing Codex runner and verification

First test whether the current session can start an independent restricted session. If the outer session's boundary prevents startup, test a supported Codex host launch path, including one user confirmation for launch when required by host policy. Verify the child session's effective permissions on either path. If host policy denies launch or no supported path exists, the installation cannot run trials.

Use `corepack pnpm verify:harness-trial -- --codex-bin <absolute-path>` for development verification. It starts independent Codex sessions, checks their model, permissions, and instruction sources, then drives tool calls through a local synthetic provider in each validated session. Acceptance requires matching session and turn identities, passing boundary checks, and collecting the expected artifacts. The base should reproduce the incorrect result, and the candidate should pass the correctness check. Model calls using existing sign-in and the installed conversation entry have separate acceptance checks.

Use `corepack pnpm harness:trial -- --manifest TASK.json --output DIRECTORY` to run a real document task during development. On macOS arm64 it uses the local Codex sign-in. The manifest supplies the task, current instructions, explicitly selected text files from the same directory, and independent text checks. The runner uses one fixed model and collects Markdown deliverables for the base, general candidate, domain candidate, and composed version. The report records input fingerprints, a summary of execution events, check outcomes, and composition rationale. Unselected global instructions block submission. Use `--allow-instruction` to include a confirmed instruction path for this trial. The report supports review. Applying or undoing a candidate and the installed conversation entry have separate acceptance checks.

Check loaded instructions at session startup as well. A test with a synthetic global `AGENTS.md` showed that `codex exec --ignore-user-config` still included those instructions in the model request. App Server `thread/start` can return `instructionSources` before submitting the task, providing a preflight for the selected materials. Keep the run pending when the host loads instructions outside the trial scope.

The first installed entry uses the structured `harness` method and the existing Wombat Skill. It uses the existing root `AGENTS.md`, selected UTF-8 files, and explicit checks. A command check uses a successful execution event in the same workspace of the real session. A file check reads the actual output in the isolated workspace. Application and undo use the trial revision. A fresh session checks the instruction source. Use `corepack pnpm verify:harness-installed` to exercise installation and the real-model comparison. Full project snapshots, multi-file candidates, trial recovery, other platforms, and the experience library have separate acceptance criteria.

### Support multiple Agent hosts

Use the CLI and the existing structured method as the common entry. The Agent that requests a trial, the Agent that edits candidates, and the Agent that executes the task have separate roles. The plan names the executor. By default, use the same host for editing and execution with separate sessions and permissions. Keep the Codex Skill as an entry point. Other Agents can use the same CLI without separate product workflows.

The TypeScript domain owns cases, independent checks, comparison rules, phase state, application and undo. Move platform qualification, instruction selection, and load evidence to TypeScript host adapters. Extract the shared trial orchestration, artifact collection, and checks from `client/src/node/codex/task-trial.ts`. Each adapter probes its host, discovers workspace instructions and dependencies, starts isolated sessions, normalizes evidence, and verifies loading in a fresh session. CLI discovery shows qualified versions, platforms, and checks. Execution binds the explicitly selected adapter and reports unknown hosts or missing capabilities.

A new plan binds the snapshot, executor and version, model, effective permissions, instruction paths and hashes, independent checks, and budget. Run all four versions on the same host and model. Test a shared change separately on each selected host and report each result. The user selects the required hosts. Keep the baseline on regression or when required evidence is missing. Version the plan separately and require a new plan when the storage format or execution conditions change.

Each host resolves its instruction precedence and imports. Show which hosts use each shared instruction. The first slice beyond Codex changes one workspace instruction file and uses its selected inputs. Later multi-file versions use the same component mapping. Record file discovery, observed loading, and behavior changes separately. Mark loading as unconfirmed when reliable source evidence is unavailable, and stop the trial if isolation cannot be established. Command checks require a successful event from the selected session. If the host cannot supply it, a file check can replace it after review of the acceptance conditions and before starting the trial.

| Host | Integration scope |
|---|---|
| Codex | Use the existing executor to qualify the common boundary first. Reuse App Server sessions and load evidence. Preserve qualified platforms. |
| Claude Code | Add this executor first. Qualify `CLAUDE.md`, structured events, and file artifacts in restricted non-interactive sessions. Verify version, precedence, and loading evidence for `AGENTS.md` separately. |
| OpenCode | Add later. Qualify non-interactive output, `AGENTS.md`, and a host process dedicated to one trial on a specific version. Verify that the trial does not attach to the user's shared service. |

Qualify the extracted orchestration with the existing synthetic Codex case. Then use a Claude Code file task to cover the baseline, both candidates, composition, application, load check, and undo. Stabilize the adapter boundary after the second host passes. For unqualified hosts, versions, and platforms, report discovery only.

### Project Harness versions

Use the existing entry to show improvement versions, candidate diffs, deliverables, and load checks. Support addition, modification, and removal of multiple workspace Harness files, including workspaces without a root `AGENTS.md`. Make application and undo recoverable after a partial write. Use later similar tasks to check for recurrence and bind the evidence to the effective configuration version.

### Use experience in later improvements

Reflect on the base run, rejected candidates, and the composed version. Keep only lessons supported by evidence. Each entry records the trigger, effective component or identifiable version, verification method, counterexamples, and invalidation conditions. Retrieve a few applicable entries by project and task conditions to inform what to inspect, what to change, and how to verify it. Record which lesson changed a later decision. Compare effects on held-out tasks with and without experience before updating proposal or verification strategies.

## Alternatives considered

Basic checks are inexpensive for issues with a deterministic rule. Task behavior still needs controlled comparison. Controlled trials add behavior and regression evidence. Use the original conditions that apply to each check. Porting the official benchmark runner would reuse the research flow and bring in benchmark data, runner permissions, and experiment directory conventions. Reuse the stage and evidence boundaries with the installed Codex execution capabilities so the product can control authorized materials, execution settings, and application scope.

On delivery, this proposal supersedes the general product scope of [on-demand checks and one plugin](../../implemented/architecture/2026-10-31-on-demand-checks.en.md). Keep the decisions on evidence collected on request, authorized edits, and one plugin. General observation, cleanup, and usage reconciliation in the [optimization lifecycle proposal](2026-10-03-optimization-lifecycle.en.md) no longer define product acceptance. This proposal owns evidence of later Harness adoption and effects.

## Acceptance criteria

- **Skill creation and updates.** Create a Skill from a selected release task. Also verify the flow for updating an existing Skill. Check evidence for the steps, references, duplication, and conflicts. Use an independent task of the same type in a new session on the target host to verify discovery, triggering, and the deliverable. Keep the candidate as a draft without a verification task. Obtain user confirmation before application.
- **Workflow across all three layers.** Use one Codex conversation entry to repair and recheck a broken reference, turn a proven release procedure into a Skill, and compare changes for a release task that misses installation verification. Confirm that each layer can run independently. Show diffs and evidence for review. Distinguish writing, loading, and effects observed in later tasks.
- **Multiple hosts.** Codex and Claude Code complete their own four runs through the same structured entry. Cover unavailable isolation, missing instruction loading, host version drift, missing artifacts, and a shared instruction that regresses on a required host. Verify application, actual loading, and undo separately.
- **Product retirement.** Remove retired commands, structured methods, Skill routes, dedicated storage and dependencies, checks, and release contents. The new workflow starts after a clean installation or an update from an existing installation. Preserve existing data during retirement.
- **Runner gate.** On a clean installation of the target platform, start actual Codex sessions from the normal entry, reuse the existing sign-in, and write readable deliverables in both copies. Use synthetic files to verify isolation of data and temporary directories, restrictions on the original project and sibling workspaces, unauthorized tool access, timeouts, cancellation, and cleanup. Preflight reports an actionable error before execution.
- **Task comparison.** Both the code and file cases go from original problem to four runs, candidate comparison, application, load check, and undo. Cover improvement, regression, no reproduction, partial failure, and resume. Check actual deliverables against independent expectations. Input or configuration changes invalidate prior evidence.
- **Version management.** A user can select a version, open the comparison, confirm application, and undo independently. Repeated requests apply the change once. Concurrent edits are preserved. The product distinguishes writing, loading, and observations from later tasks.
- **Experience reuse.** Use new cases under matching conditions to compare diagnosis, candidate choice, and validation with and without experience. Also check task quality, regressions, and added cost. Include at least one applicable case and one counterexample with different prerequisites. Improvement in natural tasks requires separate follow-up evidence.

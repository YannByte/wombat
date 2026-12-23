# Decision note: Reuse local tools and isolate each trial

[中文](2026-12-19-execution-environment.md) | English

Status: proposed

## Problem

A monthly report Skill can use Python to recalculate amounts and `pdftotext` to read text. Reinstalling tools or configuring paths for each Agent adds work. Inheriting the shell environment can expose personal credentials and extra write permissions. A Harness comparison must distinguish a missing tool, an available tool that the Agent did not use and a deliverable that failed its quality criteria.

## Proposal

Adopt the simplified option C. Reuse approved local tools, isolate each execution and record only key conditions that affect comparison. Environment is an independent [capability plugin](2026-12-13-plugin-responsibilities.en.md). Start with Local only. Keep the [core plugins](2026-12-13-core-plugins.en.md) and their dependency direction.

For [Host Native](2026-12-22-host-native.en.md) explanations, drafts and delegated analysis, the host manages tools and cancellation without preparing a trial environment. For a formal trial, Evaluation uses the same environment port to check, prepare and release an isolated copy. Tool availability in the host cannot establish availability in isolation.

### User configuration and asset ownership

Most tasks need no configuration. Local discovers existing executables in trusted locations. For users who need specific paths, the first release proposes a single optional process override, `WOMBAT_TOOLS`. The paths in this example illustrate the proposed mapping.

```json
{"python3":"/opt/homebrew/bin/python3.12","pdftotext":"/opt/homebrew/bin/pdftotext"}
```

An override takes precedence for that name. Discovery still applies to other tools. An override selects a source and grants no access. If the path is invalid, the source lacks authorization or the executable fails to start, report the tool and remedy. Never silently substitute another program. Agents share tool sources. Each checks access under its native permissions.

Workspace owns Cases and [Harness asset dependencies](2026-12-13-harness-assets.en.md). Cases need no environment declaration. A task, Case or required asset can name necessary tools. Skill scripts, Agent tool definitions and permission settings belong to the Harness. Interpreters, runtime libraries and permission limits are execution conditions. Workspace stores neither a separate Environment asset nor local tool paths.

Static checks never run project programs. Planning probes only authorized tools under isolation. If an explicitly required tool is missing, block before calling the task model and identify the source of the requirement. A PDF alone does not require Poppler. Undeclared dependencies may surface only during execution. Retain the actual errors and evidence.

The initial scope excludes project dependency analysis, version constraint resolution, virtual environment management and installation or copying of entire dependency sets. Defer persistent configuration, dedicated flags, environment management commands, tool plugins, remote backends and containers.

### Minimum contracts

Use the [Runtime session interfaces](2026-12-13-cordis-host-plugins.en.md), RunContext and Cordis scopes. The trusted entry selects components per request. Cordis injects preflight and execution capabilities separately. Agent plugins depend only on the shared session contract for environment access.

| Stage | Call and boundary |
|---|---|
| Plan | Evaluation calls `EnvironmentProvider.bind()` through the preflight port. It checks the returned EnvironmentBinding against explicit requirements and the Agent session binding. Preflight cannot start a task or write back to the workspace. Evaluation freezes the binding in the [Plan](2026-12-13-evaluation-model.en.md) and includes it in the ExecutionSpec for its [trial runner](2026-12-19-evaluation-trial-lifecycle.en.md). |
| Prepare | The trial runner in Evaluation calls `prepare(binding, context)` for each new task Trial. Local verifies authorization and fingerprints again. It prepares an isolated copy, a private home and a temporary directory. Approved tools and required runtime libraries are read-only. |
| Assemble | Environment exposes only scoped `read`, `write` and `exec` operations. The trial runner checks snapshots and stages inputs and the native Harness layout. Storage manages the archive. |
| Session | The CLI trial runner passes the session binding, model settings, cancellation signal and SessionEnvironment to `SessionProvider.open`. The trial runner submits the unchanged task through the bound session. The Agent receives only session directories, approved tools, effective permissions and optional command execution. It cannot grant more access or release the environment. |
| CLI finish | The Agent returns a SessionTurn. The trial runner closes the session and collects deliverables and required live evidence. It seals evidence through Storage and produces an ExecutionResult. Environment releases the instance. The runner uses the Cordis child scope to ensure one release even on interruption or sealing failure. Evaluation checks conditions and evidence before assessment. |
| [Native trial](2026-12-23-native-trials.en.md) | Environment binds the isolated copy and permissions to the trial across calls until execution ends. Before dispatch, check that the Agent CLI and environment can enforce the limits together. After Evaluation confirms termination and collects evidence, Environment releases the copy once. |

Task tools have no network access by default. They can write only to the trial copy and private temporary directory. Never inherit the full PATH or personal credentials. Authorize model connections separately. Codex can verify its native sandbox. [DSH](2026-12-19-dsh-execution.en.md) retains native Bash and checks the policy and arguments from `runnerCommand` before delegating to Local. Block execution if isolation cannot be verified.

Delegation passes only the command, scoped working directory, cancellation signal and output callback. Enforce the remaining deadline and output limits. Record standard output, standard error and exit status separately. On cancellation, timeout or failure, stop dispatch and terminate commands and descendants within a deadline. Mark and seal partial evidence before releasing the copy. Improvement and review use separate read-only sessions. Authorize PDF conversion for review separately.

### Comparison and recovery

EnvironmentBinding records the provider and behavior revision, platform and architecture, executable fingerprints and verifiable versions of selected tools, isolation method and permission limits. Exclude temporary paths, secrets and unrelated software. Mark unverified versions or dependencies as unknown. The binding establishes only the conditions checked. It cannot prove that all dependencies match or that the Agent used a tool.

Baseline and candidate share a binding but use separate instances. If key conditions change or cannot be verified during execution or resume, explain the differences, preserve history and stop reuse of the old baseline. Create a new plan and rerun the baseline for a new comparison. Adding a tool to a candidate grants no access. Report environment failures separately. They cannot establish a Harness regression. Reassessment of archived evidence needs no reconstruction of the execution environment.

## Alternatives considered

- **A. Fixed minimal environment.** Easy to control but can omit tools that the user already has.
- **B. Reuse the current environment directly.** Fast to prepare but can inherit extra permissions and implicit dependencies.
- **C. Reuse tools and isolate execution.** Avoid the configuration and maintenance cost of full reconstruction. Comparisons cover only verified key conditions.

## Acceptance criteria

1. An ordinary task requires no configuration or environment declaration. A PDF alone requires no specific tool. For a missing required tool, preflight reports the source and remedy with zero task model calls.
2. Two Agents share one mapping. A single override preserves discovery for other tools. Invalid or unauthorized overrides cannot fall back. Discovery runs no workspace scripts.
3. Verify native Codex isolation and delegated DSH execution. Reject paths outside the allowed scope, extra write grants and tool access to the model gateway. Block unverified isolation.
4. Isolate files, processes and sessions between variants. Replacing the interpreter or revoking authorization blocks the old plan. Changing temporary directories alone preserves comparability. Never report unknown dependencies as verified.
5. Cancellation leaves no running commands. Partial evidence remains identifiable. Without Local, static checks, history queries and deterministic reassessment of sealed evidence remain available.

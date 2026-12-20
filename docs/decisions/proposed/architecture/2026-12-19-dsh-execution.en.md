# Decision note: Run isolated trials with DeepSeek Harness

[中文](2026-12-19-dsh-execution.md) | English

Status: proposed

## Problem

Wombat can inspect a DeepSeek Harness (DSH) workspace and read selected historical traces. It cannot yet run a frozen task with DSH. If Codex runs a candidate instead, both the execution environment and the revision change. We cannot tell how DSH performs with that revision.

## Proposal

### Responsibilities and scope

Follow the [plugin package boundaries](2026-12-19-plugin-packages.en.md). Extend the existing `agent.dsh` in `@wombat/agent-dsh` under `plugins/agents/dsh/`. The first phase adds availability checks, model selection and isolated sessions for task execution. Keep [native static checks](2026-12-19-agent-static-checks.en.md) and TaskSource available independently of trials. Defer sessions for improvement, review and Skill activation checks.

Reuse the [Runtime SessionProvider](2026-12-13-cordis-host-plugins.en.md) and the [trial runner in Evaluation](2026-12-19-evaluation-trial-lifecycle.en.md). Evaluation freezes the plan and checks comparability. The runner requests an isolated copy, submits the unchanged task through a bound DSH session, collects deliverables and ensures environment release. The DSH plugin manages native configuration, session processes and event parsing. It returns execution facts in SessionTurn. When native Bash uses `runnerCommand`, DSH checks workspace grants and command arguments. It delegates command isolation, tool access and command process cleanup to the [execution environment](2026-12-19-execution-environment.en.md) through SessionEnvironment. Improvement and the reviewer can each bind a read-only session from another Agent. Keep the Harness² proposal, trial, composition and selection policies unchanged.

[WorkBuddy regression experiments](../process/2026-12-17-workbuddy-benchmark.en.md) prefer DSH for execution. This preference applies only to those experiments. The CLI retains separate Agent and model choices for each role. Keep benchmark dependencies out of the product.

### Binding and isolation

1. At planning time, check the executable, model service and isolation capabilities separately. Allow an explicit trusted entry or discovery through PATH. For a desktop launcher script, also bind the actual executable and release version. Fingerprint the program, profile, tools and permissions that affect behavior. Exclude credentials and temporary paths. Verify the binding again before opening a session.
2. Keep the existing public `model` field and use the `provider/model` route format for DSH (for example, `deepseek-account/deepseek-flash`). Parse it in `@wombat/agent-dsh` and use a trusted patch in an isolated Headless profile to configure `provider`, `model` and optional `reasoningEffort` on `agent-default-model`. Check the model route and supported parameters. Factory defaults alone cannot establish model availability. Never assume that Codex Fast or service tiers apply to DSH. Stop if the requested settings are unavailable. Never substitute silently.
3. Give each Trial a clean copy, a private `HOME`, a private `DSH_HOME` and a separate temporary directory. Initially support workspace scope only. Expose only the frozen inputs, Harness, tools and permissions. Exclude personal settings, parent instructions, credential files, past sessions and other trial outputs. Prevent workspace `.env` files, plugins and patches from overriding trusted settings. Authorize the model service separately. Deny task tools access to credentials and unauthorized networks. Enforce isolation through native DSH isolation attestation, macOS `sandbox-exec` with a local trusted model gateway, or an external container boundary with a trusted model gateway. Refuse to start if isolation cannot be enforced.

   On macOS, a separate DSH process with a verified signature serves the local account route. It disables task execution and gives the native account service read-only access to the login store. The trial process uses a private Unix socket to query the bound model and receive model events. An explicit gateway uses `deepseek-official`. Never fall back between routes.
4. The trial runner uses the copy as the working directory. The plugin launches the following command with an argument array and sends the task on standard input. Never reuse sessions or grant additional writable directories.

```sh
dsh headless --json --permission-mode workspace-write --approval-policy never -
```

### Evidence and completion

DSH standard output omits some events and can truncate long fields. The plugin uses NDJSON for progress and session identity. Keep diagnostics separate. After exit, locate the native record in the isolated directory by session ID and working directory. Never infer identity from the most recent timestamp.

| Fact | Verification |
|---|---|
| Session components | A trusted adapter binds frozen declarations to DSH services. Do not load workspace plugins. Use `tools/post-execute` to send matching commands to Local. Require all commands to succeed. For roles, use `spawn` with `delivery: caller` to wait for completion and nonempty text. Match both types of receipt to successful tool calls in the parent session. |
| Execution completed | Require exit code zero, matching opening and closing session IDs, `final.reason.kind` equal to `completed` and a matching terminal state in the native record. Record tool completion and command exit codes separately. Check deliverables and task quality separately. |
| Actual model and usage | Check the actual provider, model and requested settings for each request. Exclude unverified or mismatched runs from valid comparisons. Sum reported tokens by step. Mark missing usage as unknown. |
| Harness loading | Check the sources and content admitted to context in the task’s `agent-instructions` messages against the frozen revision. Only a full match confirms loading. Report absence only when the target file is absent and no load occurred. Truncation, omission, mismatched content or insufficient evidence leave loading unconfirmed. |
| Execution trace | Check event sequence numbers and match tool calls to results. Preserve complete authorized commands, outputs, file operations, the final reply and deliverable references. Recover truncated event details from the native record. Mark remaining gaps as incomplete. |

Before cleanup, Evaluation seals evidence through its storage ports and returns references with fingerprints. The improvement role can read complete authorized materials on demand. Blind review receives only anonymous materials. Exclude credentials and private reasoning. Report storage limits as evidence gaps. Never present a truncated copy as complete.

On cancellation or timeout, stop dispatch, terminate child processes and their descendants within a deadline, await exit, keep partial evidence and release resources. Resume from Wombat checkpoints and reuse committed results. Start a new Trial and session for a rerun. Queries, replay and reassessment must not restart DSH.

## Alternatives considered

Native Headless reuses DSH tools, permissions and instruction loading. It requires validation of event formats across versions. Embedding an SDK would require Wombat to assemble the DSH environment. Starting DSH directly from the benchmark script would bypass trial authorization, budgets and evidence sealing.

## Acceptance criteria

1. Test a missing executable, an unavailable model, configuration drift and unsupported parameters in the independent package. Start no task and never fall back to Codex. Preserve static checks, authorized trace access and historical queries.
2. Use three synthetic tasks to check a baseline without instructions, file and tool operations after loading a specific revision, and cancellation and cleanup during long output. Check the actual model, session isolation and evidence completeness or explicit gaps. Verify independence under concurrency and no surviving processes after cancellation.
3. Use native event fixtures to check mismatched sessions, sequence gaps, truncated instructions, failed commands and a failed terminal state with exit code zero. Reject incorrect attribution. Verify that reassessment adds no execution calls.
4. Use the public CLI to verify separate bindings for DSH execution, Codex improvement and Codex review. Complete the three Office tasks in the benchmark decision before multi-step comparisons. Record product execution support and formal benchmark acceptance separately.

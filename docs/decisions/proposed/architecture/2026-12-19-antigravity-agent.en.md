# Decision note: Add Antigravity Agent plugin

[中文](2026-12-19-antigravity-agent.md) | English

Status: proposed

## Problem

Wombat currently integrates only Codex, Claude Code and DSH. Workspaces that use Google Antigravity (`agy` CLI, App and IDE) have distinct rule budgets, customization directories, plugin bundles, Hook and MCP contracts, session transcripts and non-interactive execution controls. Without a native plugin, Wombat cannot check Antigravity workspace settings accurately, run frozen trials or read-only reviews with Antigravity itself, or substitute another Agent’s parser or session.

## Proposal

### Package boundaries and scope

Implement `@wombat/agent-antigravity` as a separate package under the [plugin boundaries](2026-12-19-plugin-packages.en.md).

Support selected task imports and non-interactive sessions.

### Task sources

**TaskSource (read-only trace import)**: Read Antigravity session logs (`transcript.jsonl` and `transcript_full.jsonl` across `antigravity/`, `antigravity-cli/` and `antigravity-ide/` layouts) only for an explicit user-supplied `sourceRef`. Require recorded `workspacePaths` or `cwd` to match the target project, strip private reasoning and credentials and report missing fields as gaps.

### Non-interactive execution, isolation and read-only roles

Reuse the [Runtime SessionProvider](2026-12-13-cordis-host-plugins.en.md), the [execution environment](2026-12-19-execution-environment.en.md) and the [trial runner in Evaluation](2026-12-19-evaluation-trial-lifecycle.en.md) to drive isolated sessions through the native `agy` CLI:

1. **Planning-time binding**: Check the executable (explicit trusted path or PATH), version (`agy --version`), authentication state (`agy login --status` or controlled API key) and model list (`agy models`) separately. Accept only native Antigravity `--effort` values (`none|low|medium|high|xhigh|max`) and reject unsupported settings such as Codex `fast`. Fingerprint the executable, version, settings and isolation boundary while excluding credentials and temporary paths, and verify the binding again before opening a session. Fail immediately if a requested model or parameter is unavailable; never degrade or fall back to another Agent silently.
2. **Isolation and permission boundaries**: Give each Trial a clean workspace copy, a private `HOME` and a separate temporary directory to exclude personal `~/.gemini/config/`, global plugins, MCP servers and past sessions. Pass session-scoped overrides via `--settings <file>` without writing to user settings. **Never pass `--dangerously-skip-permissions`**, because documentation notes it can bypass the terminal sandbox. Writable trials must run with `--sandbox` and sandbox-confined tool settings (such as `toolPermission: "proceed-in-sandbox"` and trial-copy-only write bounds), with `SessionEnvironment` managing the copy, tools and process cleanup and blocking task tools from accessing model credentials or unauthorized networks. Prefer controlled `GEMINI_API_KEY` authentication (with an optional trusted `GOOGLE_GEMINI_BASE_URL` gateway); allow cached account credentials only when isolation from personal `~/.gemini/config/` and task tools is verified. Refuse to start if isolation cannot be confirmed.
3. **Command shape and role separation**: Launch one non-interactive process with an argument array and never reuse `--continue` or `--conversation`. Keep writable trials (`workspace-write`) separate from read-only roles (`readOnly` for proposal, review and drafting); read-only roles additionally pass `--mode plan`, structured `--json-schema` when requested and `permissions.deny` rules blocking file writes and command execution.

```sh
agy -p --output-format stream-json --model <model> [--effort <level>] --sandbox --settings <isolated-settings.json>
```

### Evidence and completion

Consume `stream-json` events (`init`, `step_update`, `result`) on standard output for progress and `conversation_id`, keeping diagnostics on standard error. After exit, locate the native `transcript.jsonl` in the isolated directory by `conversation_id` to complete verification; never infer identity from the newest timestamp:

| Fact | Verification |
|---|---|
| Execution completed | Require exit code zero, matching opening and closing `conversation_id`, a successful terminal `result` state and a matching terminal state in the native transcript. Record tool failures and command exit codes separately. |
| Actual model and usage | Check the actual model and parameters reported by the stream and transcript against the frozen binding; exclude mismatched or unverified runs from valid comparisons. Sum reported token usage by step and mark missing usage as unknown. |
| Harness loading | Compare rules and instructions actually admitted to context against the frozen snapshot. If `stream-json` and `transcript.jsonl` do not record instruction-loading details, mark loading unconfirmed; never infer loading from static file presence. |
| Execution trace | Check step indices, tool calls and results, file changes and the final reply. Recover truncated stream fields from the native transcript and mark remaining gaps as incomplete. |

On cancellation or timeout, stop dispatch immediately, terminate the child process tree within a deadline, await exit, keep partial evidence and release the environment. Queries, replay and rescoring must never restart `agy`.

## Alternatives considered

- **Integrate through `agy acp`**: ACP stdio JSON-RPC supports multi-turn control and exposes extra data-directory flags, but it adds a stateful protocol bridge beyond Wombat’s single-trial and single-turn model. It remains a future option.
- **Integrate through `antigravity-sdk-python`**: Provides typed Python event streams, but it adds a Python 3.10+ runtime and cross-language bridge to a Node.js CLI while bypassing native `agy` CLI workspace customization loading.

## Acceptance criteria

1. Test Skill discovery and task imports in the independent package.
2. Test `TaskSource` project-ownership checks, private-reasoning stripping and gap reporting with synthetic fixtures, rejecting cross-project transcripts.
3. Test missing `agy`, unauthenticated state, unavailable models, unsupported parameters, configuration drift, fail-closed unconfirmed isolation and rejection of `--dangerously-skip-permissions` with synthetic fixtures. Never fall back to another Agent.
4. Test mismatched sessions, sequence gaps, unconfirmed instruction loading, failed commands, a failed terminal state with exit code zero, read-only write denial and clean process-tree teardown on cancellation using native event and `transcript.jsonl` fixtures.
5. Verify `agy models`, `agy -p --output-format stream-json`, isolated `HOME` credential and sandbox boundaries and `transcript.jsonl` fields against the installed `agy` version via a controlled local probe. Verify `antigravity` isolated trial binding through the public CLI, and verify that rescoring triggers no new `agy` execution.

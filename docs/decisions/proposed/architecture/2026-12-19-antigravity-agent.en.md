# Decision note: Add Antigravity Agent plugin

[中文](2026-12-19-antigravity-agent.md) | English

Status: proposed

## Problem

Wombat currently integrates only Codex, Claude Code and DSH. Workspaces that use Google Antigravity (`agy` CLI, App and IDE) have distinct rule budgets, customization directories, plugin bundles, Hook and MCP contracts, session transcripts and non-interactive execution controls. Without a native plugin, Wombat cannot check Antigravity workspace settings accurately, run frozen trials or read-only reviews with Antigravity itself, or substitute another Agent’s parser or session.

## Proposal

### Package boundaries and scope

Follow the [plugin package boundaries](2026-12-19-plugin-packages.en.md) and [native static checks](2026-12-19-agent-static-checks.en.md). Add a standalone workspace package `@wombat/agent-antigravity` under `plugins/agents/antigravity/` and register the Cordis component `agent.antigravity` with `AgentId = antigravity`. Extend the `agent` enum, `versions` map and `configurationAgents` limit in the protocol contracts, and register the plugin only at the trusted CLI composition root. Keep `@wombat/agent-support`, Workspace, Rules and Evaluation free of Antigravity product switches.

Provide three independently usable capabilities in the same package: native static adaptation (`static`), historical task reading (`source`) and non-interactive sessions (`version`, `models`, `sessions`, `readOnly`). Static checks and authorized trace imports require no installed `agy` binary, sign-in or model call. Detect Antigravity as the current Agent only when an explicit session environment variable (`ANTIGRAVITY_AGENT` or `ANTIGRAVITY_CONVERSATION_ID`) is set; otherwise require an explicit `--agent antigravity` selection.

### Native static checks and TaskSource

Based on the [Antigravity customization and CLI documentation](../../REFERENCES.md#antigravity-docs), `@wombat/agent-antigravity` interprets these native rules strictly over the authorized read-only file view without running workspace scripts, Hooks, MCP servers or CLI commands:

1. **Project root and customization roots**: Walk upward from `cwd` to find the nearest `.git` marker. When no `.git` marker exists within the authorized scope and the scope does not reach the filesystem root, start local discovery at `cwd` and mark the outer project root boundary unconfirmed. Recognize `.agents/` and compatibility directories `.agent/`, `_agents/` and `_agent/`.
2. **Instructions and Rules**: Discover `GEMINI.md`, `AGENTS.md`, `.agents/rules/*.md`, `.agents/rules.json` and `plugins/<name>/rules/*.md` from enabled workspace plugins along `cwd` to the project root. Resolve `@` rule includes statically, detect cycles and out-of-scope paths, deduplicate by canonical path and separate `always_on` from `model_decision`. Check the 24,000-byte per-file truncation limit. Estimate the 20,000-token aggregate budget for always-on rules to flag demotion risk, marking near-boundary cases unconfirmed.
3. **Skills**: Discover `.agents/skills/<name>/SKILL.md` and `.agents/skills.json` (evaluating literal `entries`, `inherits`, `include_only` and `exclude` rules with one-level directory scans). Validate required YAML frontmatter `name` and `description`; invalid candidates must not shadow valid ones. Report shadowing with workspace hierarchy taking precedence over explicit `skills.json` entries. Mark global `~/.gemini/config/` and built-in mounts outside the authorized workspace scope as unconfirmed without reading outside scope.
4. **Plugins, Hooks and MCP**: Validate `plugins/<name>/plugin.json` (including `.antigravity-plugin/plugin.json` and `.gemini-plugin/plugin.json`) and `plugins.json`, requiring native plugin `hooks.json` at the plugin root rather than `hooks/hooks.json`. Validate `hooks.json` event names (`SessionStart`, `PreToolUse`, `PostToolUse`, `PreInvocation`, `PostInvocation`, `Stop`), grouped `matcher` and `hooks` blocks for tool events, `type: "command"`, `timeout` and referenced script existence; report workspace Hooks as fail-open by default with runtime triggering unconfirmed. Validate `mcp_config.json` Stdio and Streamable HTTP (`url` or `serverUrl`) entries and flag unsupported legacy HTTP+SSE endpoints.
5. **TaskSource (read-only trace import)**: Read Antigravity session logs (`transcript.jsonl` and `transcript_full.jsonl` across `antigravity/`, `antigravity-cli/` and `antigravity-ide/` layouts) only for an explicit user-supplied `sourceRef`. Require recorded `workspacePaths` or `cwd` to match the target project, strip private reasoning and credentials and report missing fields as gaps.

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
- **Static checks only**: Reduces initial effort, but it prevents Wombat from running frozen comparisons with Antigravity itself or verifying whether a Harness edit improves Antigravity task outcomes.

## Acceptance criteria

1. Test rule discovery (`GEMINI.md`, `AGENTS.md`, `.agents/rules/`, `@` rule include cycles and the 24,000-byte cap), Skills (`SKILL.md` and `skills.json` precedence without invalid candidates shadowing valid ones), Plugins, Hooks, MCP validation and unconfirmed outer boundaries inside `@wombat/agent-antigravity`. Verify that static checks and `TaskSource` work without session providers.
2. Test `TaskSource` project-ownership checks, private-reasoning stripping and gap reporting with synthetic fixtures, rejecting cross-project transcripts.
3. Test missing `agy`, unauthenticated state, unavailable models, unsupported parameters, configuration drift, fail-closed unconfirmed isolation and rejection of `--dangerously-skip-permissions` with synthetic fixtures. Never fall back to another Agent.
4. Test mismatched sessions, sequence gaps, unconfirmed instruction loading, failed commands, a failed terminal state with exit code zero, read-only write denial and clean process-tree teardown on cancellation using native event and `transcript.jsonl` fixtures.
5. Verify `agy models`, `agy -p --output-format stream-json`, isolated `HOME` credential and sandbox boundaries and `transcript.jsonl` fields against the installed `agy` version via a controlled local probe. Verify `antigravity` static checks and isolated trial binding through the public CLI, and verify that rescoring triggers no new `agy` execution.

# Decision Note: Wombat domain Agent runtime and thin host plugin architecture

[中文](2026-12-12-wombat-agent-runtime.md) | English

Status: rejected — Prioritize host integration and defer a standalone Agent

The text below records the original proposal and its intended tests. [Host integration and shared operations](../../proposed/architecture/2026-12-13-host-operations.en.md) supersedes this proposal. It retains a thin Skill, approval checks, and continuation for long runs. The standalone conversation loop, session tree, model adapter, and fixed action list are out of scope.

## Problem

Wombat currently places multi-step workflow orchestration inside the main Skill markdown (`plugin/skills/wombat/SKILL.md` and `references/*.md`), relying on the host's main conversation model (Codex, Claude Code, DSH) to read instructions and assemble multi-turn CLI JSON requests on the fly. As task evaluation, multi-round exploration, lightweight Case regression suites, and cross-model comparisons grow, this passive Skill design hits three limits: workflow compliance drifts with host conversation length and model changes; standalone Harness governance outside regular task conversations (such as model-upgrade checks or instruction pruning) lacks a first-class interactive entry; and each new host requires maintaining bulky orchestration prose. Wombat needs its own domain Agent runtime that runs both as a standalone interactive CLI and behind thin host plugins, without weakening the deterministic safety gates in `engine/`.

## Proposal

The domain Agent is an optional interface for conversations and approvals. The [core plugin decision](../../proposed/architecture/2026-12-13-core-plugins.en.md) assigns composition to Runtime and exploration to Improvement. Evaluation and Improvement can both run without the Agent.

The domain Agent runtime uses a bounded loop to handle requests on top of `protocol/`, `engine/`, and the [dedicated per-project Wombat workspace](../../proposed/architecture/2026-12-12-wombat-workspace.en.md). The CLI and host Skill share sessions and gates. [Cordis and host plugin composition](../../proposed/architecture/2026-12-13-cordis-host-plugins.en.md) covers service assembly only. The decision loop stays independent of the framework.

### Layered architecture and module boundaries

These paths illustrate the original layout. New work follows the core plugin boundaries. The session loop needs no general Agent framework.

| Layer and path | New or updated modules | Responsibility boundary |
|---|---|---|
| `protocol/` | `contracts/workspace.ts`, `contracts/schemas.ts`, generated outputs | Add `agent_step`, `agent_status`, and `agent_sessions` under the existing `harness` method plus `AgentStepResult` (`status: 'completed' | 'awaiting_approval' | 'in_progress'`, reply prose, executed read-only step summaries, `pendingGate` approval payload, `continueToken` for segmented long runs, review report paths, and session identity). |
| `engine/src/application/` | `agent-loop.ts`, `agent-session.ts`, `agent-model.ts`, `harness.ts` | `agent-model.ts` defines a single `AgentModelPort` interface (default adapter reuses the isolated host `host.advise()` CLI channel; future direct API adapters plug in behind it); `agent-session.ts` reads and writes branching session nodes and compacted summaries through the session storage port; `agent-loop.ts` executes the bounded loop with deterministic gates, error circuit breaking, and time-sliced long-run continuation. |
| `cli/` | `src/commands/agent.ts` | Expose two CLI wrappers over those `harness` actions: standalone interactive mode `wombat agent --project <path>` (lightweight terminal REPL built on Node `readline/promises`, streaming per-Case/Trial progress on `stderr` and surfacing workspace `reports/` HTML paths) and stateless single-step mode `wombat agent step --session <id> --json` (supporting `--step-budget-ms` and `--continue`). |
| `plugin/` | `skills/wombat/SKILL.md`, `package.json` | Shrink the main host Skill into a thin bridge shell: detect Harness-improvement intent, pass project path, host identity, and selected correction excerpts to `wombat agent step`, present returned approval cards, diffs, and report paths verbatim, and forward explicit user confirmation to the next step; declare `harness-agent-runtime-v1`. |

```mermaid
flowchart LR
    Repl["Standalone CLI: wombat agent"] --> Step["wombat agent step"]
    Thin["Embedded Host Thin Skill (Codex / Claude Code / DSH)"] --> Step
    Step --> Loop["application/agent-loop.ts"]
    Loop --> Model["AgentModelPort (default: host CLI advise)"]
    Loop --> Session["Session storage (workspace.db)"]
    Loop --> Kernel["Deterministic Kernel (check / change / evaluation / lesson / cases / suites)"]
    Kernel --> Reports["workspaces/.../reports/*.html"]
```

### Lightweight loop and deterministic gates

Wombat Agent is a disciplined domain state machine over a closed allowlist of `engine/` actions, not an open-ended coding agent. Each `agent_step` runs a bounded micro-loop:

1. **Assemble bounded context with deterministic compaction**: Assemble workspace state strictly within the `AgentModelPort` input ceiling (aligned with the 128 KB limit in `roles.ts`) using three tiers: a **pinned section (never truncated)** holding `project`, `host`, `target`, active `pendingGate`, live entity pointers (`changeId`, `revision`, `evaluationId`, `suiteRunId`), and active Case / `stale` counts; a **sliding window** holding recent turns and bounded read-only result summaries (never feeding raw diffs or full logs back into model input); and **summary compaction** that folds older turns into a structured summary node appended to the session record when approaching the budget ceiling.
2. **Structured turn decision**: Call `AgentModelPort` (defaulting to the selected host's local isolated CLI channel with zero extra API keys) to obtain a strict JSON decision `{ reply, action?, approvalPrompt? }`. Invalid outputs or disallowed actions follow `roles.ts` retry bounds and fall back safely to an explanatory reply.
3. **Code-enforced auto-advance, error circuit breaking, and mandatory gates (never left to prompt compliance; derived exhaustively from the `@wombat/protocol` action union with an automated gate-coverage check covering all 38 business actions—25 existing plus 13 newly proposed—while keeping the 3 `agent_*` session actions outside the self-callable allowlist, failing closed so any unclassified action requires a gate or is rejected)**:
   - **Zero-model read-only queries and local draft/plan preparation auto-advance (19 business actions)**: Pure read-only checks, queries, and offline report rendering (`inspection.inspect`, `inspection.recheck`, `inspection.read`, `change_review`, `change_recheck`, `case_list`, `case_get`, `evaluation_status`, `exploration_status`, `suite_status`, `reflection_review`, `lesson_query`, `lesson_review`, `report_render`) and zero-model local planning or pending-draft creation that neither calls a model nor edits the target repo (`propose`, `evaluation_plan`, `suite_plan`, `lesson_propose`, `lesson_holdout`). Run automatically only within approved material scope. Verify the material and target service before sending even a bounded summary to the model. Enforce a hard cap of `maxAutoSteps = 6` (preventing runaway loops and bounding host CLI startup latency so typical turns finish in 1 to 3 hops).
   - **Error circuit breaker and immediate stop on blockers**: Cap consecutive action errors at `maxConsecutiveErrors = 2` so repeated malformed arguments (`INVALID_ARGUMENT`) do not burn host CLI cold-start latency; halt auto-advance immediately on user-actionable blockers (`CHANGE_CONFLICT`, `CASE_STALE`, `ISOLATION_UNCONFIRMED`, `TEXT_DELIVERY_ONLY`, `*_UNAVAILABLE`) and allow one explanatory turn to present options to the user.
   - **Model material transfer, sandbox execution, target-repo writes, and asset mutations require approval (19 business actions)**: Any action sending workspace or correction material to a model service and consuming model budget (`case_draft`, `reflection` — requiring explicit material-scope and model authorization even though they do not edit workspace files), isolated sandbox execution (`skill_evaluate`, `evaluation_run`, `evaluation_resume`, `evaluation_rerun`, `exploration_run`, `suite_run`, `suite_resume`), target-repo write or switch (`change_apply`, `change_undo`, `change_reselect`), or durable asset mutation or export (`case_save`, `case_update`, `case_refresh`, `case_archive`, `case_export`, `lesson_confirm`, `lesson_suspend`) follows the [shared approval contract](../../proposed/architecture/2026-12-13-core-plugins.en.md). Continue steps covered by a valid plan approval. If approval is missing, the loop pauses, persists the exact parameters, material scope, diff, budget preview, and [local static review report](../../proposed/architecture/2026-12-12-local-review-report.en.md) path (rendered through an injected `ReportRendererPort`) as a `pendingGate`, and returns it to the caller.
4. **Explicit approval and segmented execution.** For a pending action, `approveGateId` only identifies the current `pendingGate`. The trusted entry verifies the user decision, operation, and digest and registers Approval before execution. An ID alone is insufficient. Models cannot self-approve. Rejection or revision clears the pending action and resumes planning. The standalone REPL streams item progress on `stderr`. At node or round boundaries, single-step mode checks `stepBudgetMs` against [Runtime limits](../../proposed/architecture/2026-12-13-cordis-host-plugins.en.md). On yield, save a checkpoint and mark the run `paused` with reason `yielded`. The entry point returns `in_progress`, progress, and a `continueToken` for thin host plugins.

Bind the continuation token to the session, run, plan or exploration, checkpoint, and assembly fingerprint. Recheck authorization, spent and reserved slots, remaining active time, and completed work on continuation. The token cannot substitute for approval, extend the total budget, or resume a stopped run. Paused runs consume no time while awaiting approval.

### Branching session persistence and dual-entry reuse

The interactive entry point appends branching session nodes to `workspace.db` under the [Storage decision](../../proposed/architecture/2026-12-13-workspace-storage.en.md). Each node contains `nodeId`, `parentId`, `timestamp`, `kind`, `payload`, and a digest.

- **Cross-process resumption**: Whether the user exits a standalone terminal session or a host compacts (`/compact`) or restarts its main conversation, Wombat Agent resumes the exact session state and `pendingGate` by `sessionId` from the workspace database.
- **Safe branching**: Multi-round exploration or strategy pivots can fork from an earlier `nodeId` while keeping prior attempts auditable.
- **Coarse-grained actions for low latency**: Because host CLI cold starts add roughly 2 to 5 seconds per inference turn, `AgentLoop` exposes only high-level `engine/` actions rather than fine-grained file tools, keeping user turns to a small number of hops.

### Future `AgentModelPort` evolution

`AgentModelPort` fixes only the structured input and strict JSON decision contract. Version 1 bridges the current host's local isolated CLI (`codex` RPC or `claude --bare`) with zero extra key setup. When sub-second streaming or host-independent execution is needed later, a direct LLM API adapter (such as `pi-ai` or a thin native HTTP client) can plug behind `AgentModelPort` without changing `agent-loop.ts`, the session storage contract, or thin host plugins.

## Alternatives considered

- **Keep expanding orchestration prose in `plugin/skills/wombat/references/*.md`**: Lowest upfront effort, but workflow reliability drifts across hosts and models, host compaction drops progress, and standalone Harness governance has no interactive entry.
- **Embed full `pi-coding-agent` directly**: Built for open-ended coding with `read`, `write`, `edit`, and `bash` tools and intentionally without permission gates, conflicting with Wombat's invariant that workspace edits require deterministic gates and explicit confirmation.
- **Depend directly on `@mariozechner/pi-agent-core` and `pi-ai` in version 1**: Although `pi-agent-core` is lean and accepts a custom `streamFn`, pairing it with host CLI JSON-only responses and cross-process `agent_step` gate pauses would require an artificial `JSON → AssistantMessageEventStream` translation layer plus `@sinclair/typebox` and multi-provider transitive dependencies. Borrowing its minimalist loop, `StreamFn`-style port (`AgentModelPort`), and branching sessions in ~200 to 300 lines of zero-dependency TypeScript fits version 1 cleanly while keeping `pi-ai` pluggable later.
- **Use an MCP Server as the primary v1 host bridge**: Broadly portable across IDEs, but adds daemon/registration lifecycle complexity across hosts. Shipping a thin Skill over `wombat agent step` reuses existing plugin installation and capability checks immediately, while the same `agent_step` core can be exposed as an optional MCP Server later.

## Acceptance criteria

1. `wombat agent step --project <path> --host <host> --input <text> --json` auto-advances read-only steps (`inspection.inspect` → `suite_plan`) against synthetic hosts, enforces `maxAutoSteps` against infinite loops, and persists nodes to the workspace database.
2. Automated protocol-derived gate coverage checks verify that all 38 business actions have explicit classifications (failing build on any unclassified action) and the 3 `agent_*` session actions stay outside the self-callable allowlist; any model proposal for a gated action lacking approval (including model/material-sending actions `case_draft` and `reflection`, plus `change_apply`, `suite_run`, `evaluation_run`, `case_save`, `lesson_confirm`, etc.) is intercepted and returned as a `pendingGate` with `gateId` and payload digest, refusing execution with a matching `approveGateId` alone and no valid user decision and failing closed on stale or mismatched approvals.
3. Cross-process resumption and segmented long-run tests confirm that after `agent_step` exits on a `pendingGate`, a new process with the same `sessionId`, `approveGateId`, and a verifiable user decision executes the exact gated action and advances; long `suite_run` work returns `in_progress` with `continueToken` at `stepBudgetMs` and finishes without re-running completed Cases; rejecting clears the gate with zero side effects. Overnight continuation uses only remaining active time. Replaying the token must not dispatch work again.
4. Compaction and circuit-breaker tests confirm that long sessions compact within the 128 KB ceiling while preserving pinned pointers and `pendingGate`, and that two consecutive action errors or blocking errors (`CASE_STALE`, `CHANGE_CONFLICT`) halt auto-advance immediately.
5. Exercise standalone `wombat agent --project <path>` and the `plugin/skills/wombat/SKILL.md` bridge in end-to-end tests. Verify that `scripts/check-module-boundaries.mjs` permits Cordis only in Runtime composition and plugin registration entries. Run the session loop without the framework.

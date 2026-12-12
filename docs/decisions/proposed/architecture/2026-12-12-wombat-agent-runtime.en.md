# Decision Note: Wombat domain Agent runtime and thin host plugin architecture

[中文](2026-12-12-wombat-agent-runtime.md) | English

Status: proposed

## Problem

Wombat currently places multi-step workflow orchestration inside the main Skill markdown (`plugin/skills/wombat/SKILL.md` and `references/*.md`), relying on the host's main conversation model (Codex, Claude Code, DSH) to read instructions and assemble multi-turn CLI JSON requests on the fly. As task evaluation, multi-round exploration, lightweight Case regression suites, and cross-model comparisons grow, this passive Skill design hits three limits: workflow compliance drifts with host conversation length and model changes; standalone Harness governance outside regular task conversations (such as model-upgrade checks or instruction pruning) lacks a first-class interactive entry; and each new host requires maintaining bulky orchestration prose. Wombat needs its own domain Agent runtime that runs both as a standalone interactive CLI and behind thin host plugins, without weakening the deterministic safety gates in `engine/`.

## Proposal

Layer a zero-framework **Wombat Agent Runtime** (a lightweight deterministic state machine and bounded micro-loop) on top of existing `protocol/`, `engine/`, and the [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md), while shrinking host plugins into thin bridge shells so standalone CLI and embedded host usage share the exact same brain, session persistence, and safety gates.

### Layered architecture and module boundaries

Preserve existing `protocol/` → `engine/` → `cli/` → `plugin/` boundaries without adding new workspace packages or heavyweight external agent frameworks:

| Layer and path | New or updated modules | Responsibility boundary |
|---|---|---|
| `protocol/` | `contracts/workspace.ts`, `contracts/schemas.ts`, generated outputs | Add `agent_step`, `agent_status`, and `agent_sessions` under the existing `harness` method plus `AgentStepResult` (`status: 'completed' | 'awaiting_approval' | 'in_progress'`, reply prose, executed read-only step summaries, `pendingGate` approval payload, `continueToken` for segmented long runs, review report paths, and session identity). |
| `engine/src/application/` | `agent-loop.ts`, `agent-session.ts`, `agent-model.ts`, `harness.ts` | `agent-model.ts` defines a single `AgentModelPort` interface (default adapter reuses the isolated host `host.advise()` CLI channel; future direct API adapters plug in behind it); `agent-session.ts` persists branching JSONL logs and compacted summaries under workspace `sessions/`; `agent-loop.ts` executes the bounded loop with deterministic gates, error circuit breaking, and time-sliced long-run continuation. |
| `cli/` | `src/commands/agent.ts` | Expose two CLI wrappers over those `harness` actions: standalone interactive mode `wombat agent --project <path>` (lightweight terminal REPL built on Node `readline/promises`, streaming per-Case/Trial progress on `stderr` and surfacing workspace `reports/` HTML paths) and stateless single-step mode `wombat agent step --session <id> --json` (supporting `--step-budget-ms` and `--continue`). |
| `plugin/` | `skills/wombat/SKILL.md`, `package.json` | Shrink the main host Skill into a thin bridge shell: detect Harness-improvement intent, pass project path, host identity, and selected correction excerpts to `wombat agent step`, present returned approval cards, diffs, and report paths verbatim, and forward explicit user confirmation to the next step; declare `harness-agent-runtime-v1`. |

```mermaid
flowchart LR
    Repl["Standalone CLI: wombat agent"] --> Step["wombat agent step"]
    Thin["Embedded Host Thin Skill (Codex / Claude Code / DSH)"] --> Step
    Step --> Loop["application/agent-loop.ts"]
    Loop --> Model["AgentModelPort (default: host CLI advise)"]
    Loop --> Session["workspaces/.../sessions/*.jsonl"]
    Loop --> Kernel["Deterministic Kernel (check / change / evaluation / lesson / cases / suites)"]
    Kernel --> Reports["workspaces/.../reports/*.html"]
```

### Zero-dependency thin loop and deterministic gates

Wombat Agent is a disciplined domain state machine over a closed allowlist of `engine/` actions, not an open-ended coding agent. Each `agent_step` runs a bounded micro-loop:

1. **Assemble bounded context with deterministic compaction**: Assemble workspace state strictly within the `AgentModelPort` input ceiling (aligned with the 128 KB limit in `roles.ts`) using three tiers: a **pinned section (never truncated)** holding `project`, `host`, `target`, active `pendingGate`, live entity pointers (`changeId`, `revision`, `evaluationId`, `suiteRunId`), and active Case / `stale` counts; a **sliding window** holding recent turns and bounded read-only result summaries (never feeding raw diffs or full logs back into model input); and **summary compaction** that folds older turns into a structured summary node appended to `sessions/<sessionId>.jsonl` when approaching the budget ceiling.
2. **Structured turn decision**: Call `AgentModelPort` (defaulting to the selected host's local isolated CLI channel with zero extra API keys) to obtain a strict JSON decision `{ reply, action?, approvalPrompt? }`. Invalid outputs or disallowed actions follow `roles.ts` retry bounds and fall back safely to an explanatory reply.
3. **Code-enforced auto-advance, error circuit breaking, and mandatory gates (never left to prompt compliance; derived exhaustively from the `@wombat/protocol` action union with an automated gate-coverage check covering all 38 business actions—25 existing plus 13 newly proposed—while keeping the 3 `agent_*` session actions outside the self-callable allowlist, failing closed so any unclassified action requires a gate or is rejected)**:
   - **Zero-model read-only queries and local draft/plan preparation auto-advance (19 business actions)**: Pure read-only checks, queries, and offline report rendering (`check`, `recheck`, `check_findings`, `change_review`, `change_recheck`, `case_list`, `case_get`, `evaluation_status`, `exploration_status`, `suite_status`, `reflection_review`, `lesson_query`, `lesson_review`, `report_render`) and zero-model local planning or pending-draft creation that neither calls a model nor edits the target repo (`propose`, `evaluation_plan`, `suite_plan`, `lesson_propose`, `lesson_holdout`). The loop executes them automatically and feeds bounded summaries into the next turn up to a hard cap of `maxAutoSteps = 6` (preventing runaway loops and bounding host CLI startup latency so typical turns finish in 1 to 3 hops).
   - **Error circuit breaker and immediate stop on blockers**: Cap consecutive action errors at `maxConsecutiveErrors = 2` so repeated malformed arguments (`INVALID_ARGUMENT`) do not burn host CLI cold-start latency; halt auto-advance immediately on user-actionable blockers (`CHANGE_CONFLICT`, `CASE_STALE`, `ISOLATION_UNCONFIRMED`, `TEXT_DELIVERY_ONLY`, `*_UNAVAILABLE`) and allow one explanatory turn to present options to the user.
   - **Model material transfer, sandbox execution, target-repo writes, and asset mutations pause at a gate (19 business actions)**: Any action sending workspace or correction material to a model service and consuming model budget (`case_draft`, `reflection` — requiring explicit material-scope and model authorization even though they do not edit workspace files), isolated sandbox execution (`skill_evaluate`, `evaluation_run`, `evaluation_resume`, `evaluation_rerun`, `exploration_run`, `suite_run`, `suite_resume`), target-repo write or switch (`change_apply`, `change_undo`, `change_reselect`), or durable asset mutation or export (`case_save`, `case_update`, `case_refresh`, `case_archive`, `case_export`, `lesson_confirm`, `lesson_suspend`) halts automatic execution immediately, persists the exact parameters, material scope, diff, budget preview, and [local static review report](2026-12-12-local-review-report.en.md) path (rendered through an injected `ReportRendererPort`) as a `pendingGate`, and returns it to the caller.
4. **Explicit approval and segmented long-run execution**: The loop executes a gated action only when a subsequent `agent_step` supplies an `approveGateId` matching the current `pendingGate.gateId` and payload digest. Models cannot self-approve or replay stale approvals; rejecting or revising clears `pendingGate` and continues planning. For long-running gated work (such as multi-Case `suite_run` or multi-round `exploration_run`), the standalone REPL streams per-item progress on `stderr`, while single-step mode honors `stepBudgetMs` to return `status: 'in_progress'`, progress counts, and a `continueToken` at clean checkpoint boundaries so thin host plugins resume in slices without hitting host CLI tool timeouts.

### Branching JSONL session persistence and dual-entry reuse

Drawing on minimalist branching session logs, each Wombat workspace appends session nodes to `sessions/<sessionId>.jsonl` (each line storing `nodeId`, `parentId`, `timestamp`, `kind`, `payload`, and integrity digest with mode `0o600`):

- **Cross-process resumption**: Whether the user exits a standalone terminal session or a host compacts (`/compact`) or restarts its main conversation, Wombat Agent resumes the exact session state and `pendingGate` by `sessionId` from `sessions/`.
- **Safe branching**: Multi-round exploration or strategy pivots can fork from an earlier `nodeId` while keeping prior attempts auditable.
- **Coarse-grained actions for low latency**: Because host CLI cold starts add roughly 2 to 5 seconds per inference turn, `AgentLoop` exposes only high-level `engine/` actions rather than fine-grained file tools, keeping user turns to a small number of hops.

### Future `AgentModelPort` evolution

`AgentModelPort` fixes only the structured input and strict JSON decision contract. Version 1 bridges the current host's local isolated CLI (`codex` RPC or `claude --bare`) with zero extra key setup. When sub-second streaming or host-independent execution is needed later, a direct LLM API adapter (such as `pi-ai` or a thin native HTTP client) can plug behind `AgentModelPort` without changing `agent-loop.ts`, `sessions/` format, or thin host plugins.

## Alternatives considered

- **Keep expanding orchestration prose in `plugin/skills/wombat/references/*.md`**: Lowest upfront effort, but workflow reliability drifts across hosts and models, host compaction drops progress, and standalone Harness governance has no interactive entry.
- **Embed full `pi-coding-agent` directly**: Built for open-ended coding with `read`, `write`, `edit`, and `bash` tools and intentionally without permission gates, conflicting with Wombat's invariant that workspace edits require deterministic gates and explicit confirmation.
- **Depend directly on `@mariozechner/pi-agent-core` and `pi-ai` in version 1**: Although `pi-agent-core` is lean and accepts a custom `streamFn`, pairing it with host CLI JSON-only responses and cross-process `agent_step` gate pauses would require an artificial `JSON → AssistantMessageEventStream` translation layer plus `@sinclair/typebox` and multi-provider transitive dependencies. Borrowing its minimalist loop, `StreamFn`-style port (`AgentModelPort`), and branching JSONL sessions in ~200 to 300 lines of zero-dependency TypeScript fits version 1 cleanly while keeping `pi-ai` pluggable later.
- **Use an MCP Server as the primary v1 host bridge**: Broadly portable across IDEs, but adds daemon/registration lifecycle complexity across hosts. Shipping a thin Skill over `wombat agent step` reuses existing plugin installation and capability checks immediately, while the same `agent_step` core can be exposed as an optional MCP Server later.

## Acceptance criteria

1. `wombat agent step --project <path> --host <host> --input <text> --json` auto-advances read-only steps (`check` → `suite_plan`) against synthetic hosts, enforces `maxAutoSteps` against infinite loops, and persists nodes to workspace `sessions/<sessionId>.jsonl`.
2. Automated protocol-derived gate coverage checks verify that all 38 business actions have explicit classifications (failing build on any unclassified action) and the 3 `agent_*` session actions stay outside the self-callable allowlist; any model proposal for a gated action (including model/material-sending actions `case_draft` and `reflection`, plus `change_apply`, `suite_run`, `evaluation_run`, `case_save`, `lesson_confirm`, etc.) is intercepted and returned as a `pendingGate` with `gateId` and payload digest, refusing execution without a matching `approveGateId` and failing closed on stale or mismatched approvals.
3. Cross-process resumption and segmented long-run tests confirm that after `agent_step` exits on a `pendingGate`, a new process with the same `sessionId` and `approveGateId` executes the exact gated action and advances; long `suite_run` work returns `in_progress` with `continueToken` at `stepBudgetMs` and finishes without re-running completed Cases; rejecting clears the gate with zero side effects.
4. Compaction and circuit-breaker tests confirm that long sessions compact within the 128 KB ceiling while preserving pinned pointers and `pendingGate`, and that two consecutive action errors or blocking errors (`CASE_STALE`, `CHANGE_CONFLICT`) halt auto-advance immediately.
5. End-to-end integration tests exercise both standalone `wombat agent --project <path>` and the thinned `plugin/skills/wombat/SKILL.md` bridge; `scripts/check-module-boundaries.mjs` and zero new runtime dependencies pass.

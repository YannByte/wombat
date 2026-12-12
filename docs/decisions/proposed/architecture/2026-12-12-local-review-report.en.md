# Decision Note: Local static review report generation and data contract

[中文](2026-12-12-local-review-report.md) | English

Status: proposed

## Problem

As Wombat adds task deliverable comparisons, Skill trigger verification, multi-round exploration, blind quality reviews, and cross-model or Harness-pruning regression suites, raw terminal text or JSON makes it hard for users to judge what changed, why it helped, whether anything regressed, and whether to apply it. Both [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md) and [Wombat domain Agent runtime](2026-12-12-wombat-agent-runtime.en.md) reserve `reports/<reportId>.html`, but do not yet define its generator, trigger timing, module ownership, offline security boundaries, or view contract. This sub-decision closes the human-review delivery loop.

## Proposal

Ship a **deterministic single-file offline static HTML review report** as version 1: zero model calls, zero local daemon or HTTP server, and zero external CDN or network fetches. TypeScript renders saved evaluation, exploration, trigger, suite, and change records directly into `reports/<reportId>.html` inside the project's Wombat workspace.

### Trigger timing and module ownership

| Layer and path | New module or entry | Responsibility boundary |
|---|---|---|
| `protocol/` | `contracts/workspace.ts`, `contracts/schemas.ts`, generated outputs | Add read-only action `report_render` and `ReportResult` under the existing `harness` method (returning `reportId`, absolute HTML path, covered record references, and timestamp). |
| `engine/src/application/` | `report.ts` (view-model assembly and `ReportRendererPort`) | `report.ts` loads `evaluationId`, `exploration` baseline, `skillEvaluationId`, `suiteRunId`, or `changeId` into a sanitized, byte-bounded read-only `ReviewReportModel` (consuming pre-aggregated `effectiveScope` and host-reported Token usage directly from `Evaluation` and `Suite` records without estimating counts), invokes an injected `ReportRendererPort` to obtain HTML text, and persists it via `atomicWrite(..., 0o600)` into workspace `reports/`; `engine` never reverse-depends on `cli`. |
| `cli/` | `src/report-html.ts` (`ReportRendererPort` implementation) and `wombat view` | `cli/src/report-html.ts` implements the self-contained offline HTML renderer (inline CSS, inline SVG graphics, minimal client script) and injects it into `engine` at the CLI composition root (serving `wombat view`, `wombat system call`, and `wombat agent`); users can run `wombat view --project <path> [--evaluation|--suite|--change <id>]` on demand (with optional `--open`), and `agent_step` uses the same injected port automatically after completed runs or on diff/comparison `pendingGate` states to include `reportPath`. |

### Visual layout and real-data boundaries

Prefer clear graphics and plain language over raw engineering jargon while strictly honoring `@wombat/protocol` schemas and [privacy rules](../../../reference/privacy.en.md) without fabricating unavailable fields:

- **Top executive visual strip**: Inline SVG progress ring for required criteria pass rate, comparison bars consuming pre-aggregated task execution Token deltas separately from Wombat review overhead from `Evaluation`/`Suite` records (marking unreported counts `unavailable` without report-side estimation), dumbbell shift bars for trigger accuracy, and an explicit `effectiveScope` badge (`workspace` or `workspace+user` with read-only mount provenance).
- **Outcome comparison with technical drawer (regression-first master–detail)**: Use a master–detail split layout with a left Case list (sorting regressions and items needing attention first, with status and `stale` filters plus `J`/`K` keyboard navigation) and a right inspection canvas showing plain-language before-and-after cards alongside deliverable previews; clicking a Grader `quote` highlights the exact excerpt inline inside the deliverable, while raw commands, event IDs, and artifact `sha256` digests stay in a collapsed technical drawer with adaptive light and dark themes.
- **Privacy-preserving Skill trigger charts**: Inline SVG grouped bar charts comparing baseline and candidate activation and false-trigger rates across `development` and `holdout` splits; per-case rows display only `case.id`, `promptSha256`, evidence tier, and outcome without fabricating or leaking unpersisted prompt text.
- **Revision DAG, diffs, and suite matrix**: Render an interactive revision DAG for `ExplorationResult` (showing `invariant`, `domain-specific`, `combined`, fallback edges, and eligible recommendations) linked to each `ChangeResult` diff; render cross-model and Harness-pruning comparison matrices with `stale` skip badges for `SuiteResult`.
- **First-class blind review and gap states**: Mask A/B labels by default with a local reveal toggle, render `ANONYMITY_UNAVAILABLE`, `unconfirmed`, and capability gaps explicitly, and provide a copyable confirmation command carrying exact `changeId`, `revision`, `activationVersion`, and `verification` references (or matching `approveGateId` guidance) without allowing the static page itself to mutate workspace files.

### Security and size bounds

- **Offline self-containment and XSS protection**: Strictly HTML-escape all text originating from workspace files, diffs, artifact excerpts, grader rationales, and reflections, and safely encode embedded JSON payloads; set a strict inline `Content-Security-Policy` disallowing all external requests and framing (`frame-ancestors 'none'`).
- **Bounded report size**: Cap each static HTML file at 2 MB, truncating oversized artifact previews and diffs safely with explicit truncation notices and local archived paths so browsers stay responsive.

## Alternatives considered

- **Shipping a local `localhost` HTTP server with in-page apply and rerun buttons in version 1**: Offers richer click-to-act UX, but adds port management, CSRF/origin validation, daemon lifecycle cleanup, and firewall friction; a zero-server static HTML report paired with copyable commands or `wombat agent` / host confirmation has zero background overhead and archives cleanly, leaving a local server as a clean later phase if needed.
- **Bundling a frontend build pipeline or loading CDN chart/CSS libraries**: Conflicts with offline availability, zero external network requests, and lightweight dependencies; pure TypeScript templates with inline semantic CSS and inline SVG deliver visual reports with zero extra dependencies.

## Acceptance criteria

1. Deterministic tests verify `report_render` and `wombat view` make zero model calls, open no network ports, write `0o600` self-contained offline HTML under workspace `reports/`, contain no external URLs, and resist XSS when given synthetic artifacts or diffs containing `<script>` and `</script>`.
2. Mapping tests cover `EvaluationResult`, `SkillEvaluation`, `ExplorationResult`, `SuiteResult`, and `ChangeResult`, verifying explicit rendering of `ANONYMITY_UNAVAILABLE`, `unconfirmed`, and `stale` skips, zero raw prompt leakage on Skill trigger reports, and exact `verification` references in copyable apply commands.
3. Integration with `wombat-agent-runtime` confirms CLI injects the renderer via `ReportRendererPort`, `node scripts/check-module-boundaries.mjs` verifies zero reverse dependency from `engine` to `cli`, and `pendingGate` states requiring diff or comparison review automatically populate `reportPath` in `AgentStepResult` while leaving the target repository untouched.

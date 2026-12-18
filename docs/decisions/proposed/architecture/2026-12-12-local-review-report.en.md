# Decision Note: Local static review report generation and data contract

[中文](2026-12-12-local-review-report.md) | English

Status: proposed

## Problem

Users need to see what changed, what improved, which tasks regressed, and whether to apply a revision. Terminal text and JSON make it hard to review multiple rounds of exploration, task deliverables, Skill triggers, and cross-model regressions together. The [Storage decision](2026-12-13-workspace-storage.en.md) places reports in the project workspace’s `reports/` directory. This decision defines when the [host and CLI](2026-12-13-host-operations.en.md) request reports, how they read committed results, and how to display them safely offline.

## Proposal

Review depends only on read interfaces. The [module decision](2026-12-13-module-boundaries.en.md) supersedes the file placement below. The paths illustrate the original proposal.

Ship a **deterministic single-file offline static HTML review report** as version 1: zero model calls, zero local daemon or HTTP server, and zero external CDN or network fetches. TypeScript renders saved evaluation, exploration, trigger, suite, and change records directly into `reports/<reportId>.html` inside the project's Wombat workspace.

### Trigger timing and module ownership

| Layer and path | New module or entry | Responsibility boundary |
|---|---|---|
| `protocol/` | `contracts/workspace.ts`, `contracts/schemas.ts`, generated outputs | Add read-only action `report_render` and `ReportResult` under the existing `harness` method (returning `reportId`, absolute HTML path, covered record references, and timestamp). |
| `engine/src/application/` | `report.ts` (view-model assembly and `ReportRendererPort`) | `report.ts` loads `evaluationId`, `exploration` baseline, `skillEvaluationId`, `suiteRunId`, or `changeId` into a sanitized, byte-bounded read-only `ReviewReportModel` (consuming pre-aggregated `effectiveScope` and host-reported Token usage directly from `Evaluation` and `Suite` records without estimating counts), invokes an injected `ReportRendererPort` to obtain HTML text, and persists it via `atomicWrite(..., 0o600)` into workspace `reports/`; `engine` never reverse-depends on `cli`. |
| `cli/` | `src/report-html.ts` (implements `ReportRendererPort`) and `wombat view` | The CLI injects a single-file HTML renderer with inline CSS, SVG, and minimal scripts. `wombat view` and structured CLI requests share the render operation. Users can select a project and result and open the file with `--open`. Include `reportPath` when a run finishes or a diff or comparison needs review. |

### Visual layout and real-data boundaries

Prefer clear graphics and plain language over raw engineering jargon while strictly honoring `@wombat/protocol` schemas and [privacy rules](../../../reference/privacy.en.md) without fabricating unavailable fields:

- **Top executive visual strip**: Inline SVG progress ring for required criteria pass rate, comparison bars consuming pre-aggregated task execution Token deltas separately from Wombat review overhead from `Evaluation`/`Suite` records (marking unreported counts `unavailable` without report-side estimation), dumbbell shift bars for trigger accuracy, and an explicit `effectiveScope` badge (`workspace` or `workspace+user` with read-only mount provenance).
- **Outcome comparison with technical drawer (regression-first master–detail)**: Use a master–detail split layout with a left Case list (sorting regressions and items needing attention first, with status and `stale` filters plus `J`/`K` keyboard navigation) and a right inspection canvas showing plain-language before-and-after cards alongside deliverable previews; clicking a Grader `quote` highlights the exact excerpt inline inside the deliverable, while raw commands, event IDs, and artifact `sha256` digests stay in a collapsed technical drawer with adaptive light and dark themes.
- **Privacy-preserving Skill trigger charts**: Inline SVG grouped bar charts comparing baseline and candidate activation and false-trigger rates across `development` and `holdout` splits; per-case rows display only `case.id`, `promptSha256`, evidence tier, and outcome without fabricating or leaking unpersisted prompt text.
- **Revision DAG, diffs, and suite matrix**: Render an interactive revision DAG for `ExplorationResult` (showing `invariant`, `domain-specific`, `combined`, fallback edges, and the source of the selected delivery) linked to each `ChangeResult` diff; render cross-model and Harness-pruning comparison matrices with `stale` skip badges for `SuiteResult`.
- **First-class blind review and gap states**: Mask A/B labels by default with a local reveal toggle, render `ANONYMITY_UNAVAILABLE`, `unconfirmed`, and capability gaps explicitly, and provide a copyable review command carrying exact `changeId`, `revision`, `activationVersion`, and `verification` references. A trusted entry verifies approval again. The static page cannot change workspace files.

### Security and size bounds

- **Offline self-containment and XSS protection**: Strictly HTML-escape all text originating from workspace files, diffs, artifact excerpts, grader rationales, and reflections, and safely encode embedded JSON payloads; set a strict inline `Content-Security-Policy` disallowing all external requests and framing (`frame-ancestors 'none'`).
- **Bounded report size**: Cap each static HTML file at 2 MB, truncating oversized artifact previews and diffs safely with explicit truncation notices and local archived paths so browsers stay responsive.

## Alternatives considered

- A local HTTP service could support in-page apply and rerun actions but would need port management, origin checks, and lifecycle control. A single file supports offline archiving. Users return to the host or CLI to confirm operations.
- **Bundling a frontend build pipeline or loading CDN chart/CSS libraries**: Conflicts with offline availability, zero external network requests, and lightweight dependencies; pure TypeScript templates with inline semantic CSS and inline SVG deliver visual reports with zero extra dependencies.

## Acceptance criteria

1. Deterministic tests verify `report_render` and `wombat view` make zero model calls, open no network ports, write `0o600` self-contained offline HTML under workspace `reports/`, contain no external URLs, and resist XSS when given synthetic artifacts or diffs containing `<script>` and `</script>`.
2. Mapping tests cover `EvaluationResult`, `SkillEvaluation`, `ExplorationResult`, `SuiteResult`, and `ChangeResult`, verifying explicit rendering of `ANONYMITY_UNAVAILABLE`, `unconfirmed`, and `stale` skips, zero raw prompt leakage on Skill trigger reports, and exact `verification` references in copyable apply commands.
3. Verify that the CLI injects `ReportRendererPort` and business modules have no dependency on the CLI. When a diff or comparison needs review, both interfaces receive `reportPath`. No files appear in the project. Copying a command cannot authorize writes.

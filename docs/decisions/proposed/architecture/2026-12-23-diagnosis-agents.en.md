# Decision Note: Isolate diagnosis Agents by execution and inspect evidence on demand

[中文](2026-12-23-diagnosis-agents.md) | English

Status: proposed

## Problem

A history window can contain hundreds of steps. A successful wrapper can hide a failed test. Sending only local findings excludes unknown deviations. Opening a model session for every record wastes resources on executions without observable results. One request can leave too little evidence to test competing explanations.

## Proposal

The [single CLI decision](../product/2026-12-24-single-cli.en.md) replaces the Native entry point in D5. Host delegation and independence requirements remain. Conflicting proposals and acceptance criteria below no longer apply.

This decision replaces the single call per execution in the [analysis method](2026-12-21-diagnosis-analysis.en.md). It also replaces permission for the main session to submit formal diagnosis opinions under the [Diagnosis plugin](2026-12-21-diagnosis-plugin.en.md), [host handoff](2026-12-22-host-native.en.md) and [product decision](../product/2026-11-20-harness-improvement.en.md#diagnosis). Keep the five modules, history scope, independent trial requirements and read-only queries. See the [CLI guide](../../../guides/cli.en.md) for commands and limits.

| Decision | Execution constraint |
|---|---|
| D1 Shared method | Diagnosis supplies common role prompts, approved evidence, citation checks and report semantics. The entry point controls dispatch and evidence delivery. |
| D2 Local processing | Pair calls and results. Preserve wrapper and inner status, time, measured usage, retries, detours and recoveries. Report static findings and similar symptoms separately. |
| D3 Open discovery | An Agent can identify new deviations even if all steps succeeded. Separate observations, interpretations and verified attribution. |
| D4 Individual inquiry | One diagnoser identifies behavior, traces causes and checks counterevidence in one execution. It can report several observations. Trace analysis only supplies candidate links. Inspect workspace sections on demand. Check each section ID, line and quote. Require an observable step for proposed experiments and keep them separate from historical attribution. |
| D5 Host delegation | The main session explains, scopes, delegates and reports. Use an authorized host subagent with fresh context for each formal role. Keep the task pending if unavailable. Never start an independent model as a fallback. |
| D6 CLI | Explicit model selection enables session and time limits plus optional total usage limits. Limit turns and optional usage for each inquiry. Screening, linking and grouping consume sessions too. |
| D7 Context | Reuse a read-only thread within an inquiry. Isolate executions. Report unsupported continuation. Keep original references in derived reports and return the same result for identical submissions. |
| D8 Evidence | Use step IDs to read approved event fields, links, effects, version anchors and current configuration leads. Deny arbitrary paths and commands. Current files cannot prove past use. |
| D9 Across tasks | A separate consolidator checks mechanisms, historical anchors and counterevidence by layer across tasks. Count similar symptoms separately when a common cause lacks support. |
| D10 Evidence check | An observable result, effect or verdict suffices. Stop before model binding if all results are unknown and no other observation is available. |
| D11 Scope | Rank all eligible tasks locally before dispatch. In selective mode investigate the shortlist first. Triage can screen the remaining summaries within budget. Separate local leads, model selection, deferrals and actual reviews. Full mode investigates eligible executions directly. |

Usage limits depend on cumulative counts after a turn. A turn can exceed the threshold. When a configured limit requires a missing count, stop further dispatch in that scope. The host manages delegation and cancellation. Reported provenance cannot certify independent trials or actual consumption.

The [analysis method](2026-12-21-diagnosis-analysis.en.md) defines the evidence for each role. Both inquiry methods assemble the same questions from the frozen execution before adding transport instructions. Only the authorized history scope can supply evidence. Distinguish a completed inquiry with evidence gaps, a rejected response and an unfinished inquiry. Each remains queryable without dispatching another model.

## Alternatives considered

- One request per trace simplifies cost control but requires advance selection of all relevant evidence.
- Investigating only local findings reduces cost but limits discovery to known rules.
- The main session has useful context but its earlier conclusions can bias independent inquiry.

## Acceptance criteria

1. Check evidence, denominators, attribution and session counts for nested failures, repeated detours, unknown outcomes and successful traces. Report unsupported responsibility, unauthorized or repeated reads and exhausted budgets.
2. Compare observations, attribution and grouping for frozen inputs at both inquiry methods. Reject inherited context, false references and changed materials. Check thread reuse within an execution and isolation between executions and grouping.
3. Give both inquiry methods the same bilingual tasks with one or two requested commands. Check the prompt, evidence, response and saved result for complete and partial coverage, prohibition and a placeholder script. Reject false omissions. Accept a corrected response that reports only gaps. Verify 3 affected tasks and 3 counterexamples among 6 equivalent requests. Group equivalent explanations only with matching historical evidence.
4. Check delegation, cancellation and recovery in a live host. Use independently labeled history with hidden answers. Compare local checks, selective inquiry and full inquiry. Report new verifiable findings, misses, incorrect attribution, elapsed time, measured usage and gaps. Require evidence, a specific change location and a verification method for each actionable issue. Fixed responses test the protocol only.

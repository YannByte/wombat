# Decision note: Separate exploration, delivery selection and final workspace verification

[中文](2026-12-14-exploration-and-final-verification.md) | English

Status: proposed

## Problem

The earlier design graded each batch, ranked revisions and updated a recommendation. Identical grades could leave several deliveries tied. Reusing an output when keeping the origin also attributed an earlier execution to a new composition. Both choices obscured which change deserved verification.

## Proposal

This decision supersedes the rules below in part. The linked decisions own the detailed contracts and acceptance criteria. See the [Harness² references](../../REFERENCES.md).

- The [improvement loop](2026-12-13-harness-improvement-loop.en.md) removes batch rankings, pairwise tournaments, recurring recommendations, mandatory failed-grade citations and content deduplication that prevents fresh trials. Compositions can reuse earlier revisions. Keeping the origin requires a fresh execution. Select a delivery only at the end.
- The [evaluation model](2026-12-13-evaluation-model.en.md) removes default model grading of each probe, automatic follow-up and semantic baseline comparisons during exploration. Move optional content grading, dispute review, multiple cases and repeated comparisons to final verification of the selected revision. Standalone evaluation retains these capabilities.
- [Core plugins](2026-12-13-core-plugins.en.md) retain their responsibilities and dependency direction. Compare complete steps. Exclude intermediate grades and completion order from selection. Keep frozen conditions, isolation, material authorization, checkpoints, external score isolation and write approval.

## Alternatives considered

Grading every trial can reveal regressions early but repeats evidence review and influences composition. Recommending the winning revision immediately saves verification work but can spread a chance success to other tasks. Verifying only the selected revision when a recommendation is needed separates that cost. A failed verification leaves no automatic runner-up.

## Acceptance criteria

Trace the starting revision, delivery selection and final verification through one history. If selection succeeds and verification fails, keep one selection and leave the workspace unchanged. Resuming verification must not repeat composition, selection or charges.

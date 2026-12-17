# Decision record for delivery selection and independent evaluation

[中文](2026-12-14-exploration-and-final-verification.md) | English

Status: proposed

## Problem

The earlier design graded each batch, ranked revisions and updated a recommendation. Identical grades could leave several deliveries tied. Reusing an output when keeping the origin also attributed an earlier execution to a new composition. Both choices obscured which change deserved verification.

## Proposal

This decision supersedes the rules below in part. The linked decisions own the detailed contracts and acceptance criteria. See the [Harness² references](../../REFERENCES.md).

- The [improvement loop](2026-12-13-harness-improvement-loop.en.md) removes batch rankings, pairwise tournaments, recurring recommendations, mandatory failed-grade citations and content deduplication that prevents fresh trials. Compositions can reuse earlier revisions. Keeping the origin requires a fresh execution. Select a delivery only at the end.
- The [evaluation model](2026-12-13-evaluation-model.en.md) reserves grading, dispute review, multiple cases and repeated comparisons for separate evaluation requests. Return the selected trial’s file references directly. External judges score the same files.
- [Core plugins](2026-12-13-core-plugins.en.md) retain their responsibilities and dependency direction. Compare complete steps. Exclude intermediate grades and completion order from selection. Keep frozen conditions, isolation, material authorization, checkpoints, external score isolation and write approval.

## Alternatives considered

Grading every trial costs more and can influence later compositions. Running again after selection can produce a different delivery. Returning the selected files preserves the evidence for selection. A single success cannot establish gains on other tasks. Users decide whether to adopt a revision.

## Acceptance criteria

Seal one result. Verify that the hashes of the delivered files and the files sent for external scoring match the selected trial. Queries and recovery cannot repeat execution, charges or selection. Exploration makes no workspace recommendation and leaves the active revision and files unchanged.

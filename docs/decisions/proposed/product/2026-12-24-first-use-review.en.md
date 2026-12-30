# Decision Note: Test the environment overview and read-only review in the first release

[中文](2026-12-24-first-use-review.md) | English

Status: proposed

## Problem

A higher total score can hide a missed requirement. Developers need to inspect regressions and evidence before adopting a revision.

## Proposal

This decision supersedes the plan in the [main product decision](2026-11-20-harness-improvement.en.md) to defer offline review until after validation of the core results. In the first release, test the accuracy of the first recommendation and whether developers understand its basis. Keep the three independent capabilities, [CLI interaction and authorization boundaries](2026-12-24-cli-authorization.en.md) and [run review rules](2026-11-20-harness-improvement.en.md#run-review). The following experience requirements await verification.

### Review on demand

Use the same saved result for a short answer in conversation and in the CLI. For a detailed review, offer a local, read-only HTML file. Show the relevant parts of the snapshot for each question. Allow direct access to each part. Explain which conclusions the missing evidence prevents.

| User decision | Evidence to inspect |
|---|---|
| Should I keep this change? | Compare the original and candidate on the same task side by side. Show critical regressions and unknowns first. Then show behavior, outputs, instruction changes and comparable costs. A file reference alone cannot identify a responsible sentence. |

Open the selected trial record and show the task, versions, evidence and unverified requirements.

Use only authorized, saved evidence. Opening the snapshot must not access the network, execute project content, call a model or write changes. Include the time of generation and versions. If offline review is unavailable, keep the conclusion and evidence references in the original interface. Users can continue without opening a page.

### Return visits

When users ask whether a problem has recurred, check the behavior to preserve, the adopted revision and comparable tasks. Separate original and candidate trial results from later observations in real work. A write receipt alone confirms only the file change. State when too few comparable tasks have occurred to assess recurrence. New evidence collection remains subject to authorization.

## Alternatives considered

- Focus on the first recommendation and defer all visual review. This takes less work, but leaves the interpretation of empty results untested. It also makes regressions hidden by aggregate scores harder to check.
- Build a permanent dashboard, desktop application or service for trends across projects. These need ongoing collection and maintenance. Defer them and first test whether snapshots on demand reduce the effort of review.

<a id="acceptance"></a>

## Acceptance criteria

1. Start timing when the result appears. Within 30 seconds, a developer who did not design the experience should identify the scope, one verified fact and a decision or limitation, and locate supporting evidence. If no assets are visible, the developer should identify the scope checked. Record completions, participants, elapsed time and misinterpretations per scenario. The 30-second target awaits validation.
3. Use the same reproducible material to compare a conversation or terminal summary alone with the option to inspect a snapshot. Include a higher total score with a missed required check and an inconclusive result. Record whether users identify the risk, decide to keep the original or obtain evidence, and locate the step and related edit. All three presentations must agree on conclusions, counts and unknowns.
4. Request a known repair and a comparison of two supplied revisions directly. Neither requires an overview. Open the snapshot offline and check for new execution or writes. Check follow-up conclusions with only a write receipt, an observed recurrence and incomparable conditions.
6. Supply separate records for a missing check result, a failed check and a file edited after verification. Users can identify verified behavior, missing tests and the version to check. Viewing a result never starts a retest.

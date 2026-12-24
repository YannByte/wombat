# Decision Note: Test the environment overview and read-only review in the first release

[中文](2026-12-24-first-use-review.md) | English

Status: proposed

## Problem

Developers who ask Wombat to look at a project may have no specific repair in mind. A count of findings or a message that gives no recommendation leaves them unsure what Wombat checked, what the evidence supports and what to examine next. Automatic selection can return no tasks even when useful records exist. After a Skill edit, a higher overall score can hide a missed requirement.

## Proposal

This decision supersedes the plan in the [main product decision](2026-11-20-harness-improvement.en.md) to defer offline review until after validation of the core results. In the first release, test the accuracy of the first recommendation and whether developers understand its basis. Keep the three independent capabilities, [CLI interaction and authorization boundaries](2026-12-24-cli-authorization.en.md) and [run review rules](2026-11-20-harness-improvement.en.md#run-review). The following experience requirements await verification.

[Mole](../../REFERENCES.md) informed the separation of analysis from action. Developers can stop after an overview or start with a known problem or two versions. Verify the value of Wombat through task behavior and outcomes. Historical duration measures only the time spent.

### First use

| Available evidence | What the first response must show | Where to stop |
|---|---|---|
| Access to the current project only | Identify the project, host, main assets, applicable scope, one source, static risks and gaps. If no assets are visible, state where Wombat looked. | Read no history and make no additional model calls. A static pass cannot establish task quality. |
| Selected history with reliable records | Show the time window, the share of tasks with conclusive results and observed behavior. Separate local selection, actual investigations and tasks awaiting review. | If selection returns no tasks, keep the verified observations and state what remains unknown. Do not add tasks just to fill the review limit. |
| A lead worth investigating | Show a representative task, related implementation and counterevidence. Identify one question to check first and what would disprove the hypothesis. | With conflicting evidence or a version mismatch, propose only a test. Current settings cannot establish past loading. |
| Sufficient coverage with no reason to change | Describe the verified behavior, scope and evidence. Recommend keeping the current setup. | Require no further trials or edits. |

Distinguish unselected history, an empty sample, unavailable sources and partial coverage. Keep the available results. Give one minimal next step only if more evidence could change the decision. An overview can satisfy the request on its own.

Explain the limit and its effect in terms users can verify. For example, “Analyzed 462 of 500 tasks from the past 7 days. See the report for why we skipped 38.” Count missing results separately from failures. For a file check, say “We checked project files only. We cannot tell whether the Agent followed the instructions.” Avoid labels such as “Incomplete records” or “No model called” alone. Use natural wording in both languages.

### Review on demand

Use the same saved result for a short answer in conversation and in the CLI. For a detailed review, offer a local, read-only HTML file. Show the relevant parts of the snapshot for each question. Allow direct access to each part. Explain which conclusions the missing evidence prevents.

| User decision | Evidence to inspect |
|---|---|
| What is in the working environment? | From a directory or workflow entry, locate relevant instructions, Skills, Hooks and their sources. Distinguish static discovery from actual use. |
| Which problem warrants a change? | Follow a behavior summary to a representative task. Check the goal, key steps, recovery, counterexamples, related implementation and smallest useful test. |
| Should I keep this change? | Compare the original and candidate on the same task side by side. Show critical regressions and unknowns first. Then show behavior, outputs, instruction changes and comparable costs. A file reference alone cannot identify a responsible sentence. |

Open the report at the selected finding or record. Identify the task, versions and evidence for each check. Align changes by acceptance criterion. From a regression, show the steps, outputs and related file changes on both sides. State the working directory, action and expected result for the smallest useful check. Keep the selection on return to the terminal.

Use only authorized, saved evidence. Opening the snapshot must not access the network, execute project content, call a model or write changes. Include the time of generation and versions. If offline review is unavailable, keep the conclusion and evidence references in the original interface. Users can continue without opening a page.

### Return visits

When users ask whether a problem has recurred, check the behavior to preserve, the adopted revision and comparable tasks. Separate original and candidate trial results from later observations in real work. A write receipt alone confirms only the file change. State when too few comparable tasks have occurred to assess recurrence. New evidence collection remains subject to authorization.

## Alternatives considered

- Focus on the first recommendation and defer all visual review. This takes less work, but leaves the interpretation of empty results untested. It also makes regressions hidden by aggregate scores harder to check.
- Build a permanent dashboard, desktop application or service for trends across projects. These need ongoing collection and maintenance. Defer them and first test whether snapshots on demand reduce the effort of review.

<a id="acceptance"></a>

## Acceptance criteria

1. Start timing when the result appears. Within 30 seconds, a developer who did not design the experience should identify the scope, one verified fact and a decision or limitation, and locate supporting evidence. If no assets are visible, the developer should identify the scope checked. Record completions, participants, elapsed time and misinterpretations per scenario. The 30-second target awaits validation.
2. Use the same project with no history selected, no samples, partial evidence with no picks, sufficient evidence for no change and a need for more evidence. Check the first response against the actual read scope. Never infer a clean result from zero picks or extend access to fill the overview.
3. Use the same reproducible material to compare a conversation or terminal summary alone with the option to inspect a snapshot. Include a higher total score with a missed required check and an inconclusive result. Record whether users identify the risk, decide to keep the original or obtain evidence, and locate the step and related edit. All three presentations must agree on conclusions, counts and unknowns.
4. Request a known repair and a comparison of two supplied revisions directly. Neither requires an overview. Open the snapshot offline and check for new execution or writes. Check follow-up conclusions with only a write receipt, an observed recurrence and incomparable conditions.
5. Ask a first-time user to select the second finding in the terminal. In the report, locate evidence for the same task, the relevant file and the smallest useful check. On return, continue with that finding. Test both languages and a narrow terminal. Users must be able to decide whether to continue without opening the report.
6. Supply separate records for a missing check result, a failed check and a file edited after verification. Users can identify verified behavior, missing tests and the version to check. Viewing a result never starts a retest.

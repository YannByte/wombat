# Decision Note: Check output and evidence queries for agents

[中文](2026-12-10-check-output-contract.md) | English

Status: proposed

## Problem

Check previously stopped traversal at 96 Markdown documents and cut off results at 180 findings. A check of the Wombat repository hit both limits, leaving returned findings unable to show whether the remaining documents had been inspected. Meanwhile, the CLI enforces a hard 2 MiB JSON output limit, and even results within that transport limit can consume a large share of an agent's context. Scan completion, stdout display size, and access to full evidence therefore need separate signals.

## Proposal

Check returns one bounded structured response and stores the complete record locally. The default response helps an agent decide what to do next. It includes the inspected scope, coverage gaps, totals by status, and a small set of actionable findings. Each finding preview retains the issue, source location, `findingId`, and a repair reference when available. Show coverage gaps and confirmed issues first, followed by unconfirmed items that can affect the conclusion. Passing checks contribute to counts by default. The summary can group references to the same missing target while keeping findings for each source available for query.

| Action | Result and boundary |
|---|---|
| `check` | Scan the selected scope and persist the complete result of one check. Return a summary, `checkId`, the full report location, and the number of findings returned. |
| `check_findings` | Query the record identified by `checkId` by path, rule, or status, or retrieve one finding's evidence by `findingId`. Apply an output budget and report matched and returned counts. Queries read saved evidence without rescanning or paging. |
| `recheck` | Recheck the original finding when given a `findingId`. For a full recheck, summarize new, resolved, and open findings, plus findings whose correspondence is unconfirmed. Both forms can refer to findings that appeared only in the complete record. |

The configuration host and explicitly selected entries define the scan scope. Check that local references exist and follow materials that an explicit workflow step depends on. For ordinary reading links, check existence and use the purpose of the reference to decide whether to inspect the target's contents. Maintain path boundaries, cycle detection, deduplication, and explicit records of unreadable inputs. Remove the fixed document and finding counts for the entire check. Report coverage gaps separately. An empty result excerpt still requires checking scan completion and the totals in the full record.

Keep 2 MiB as the CLI transport limit. Set a much smaller default UTF-8 byte budget for agents and calibrate it using output sizes and task outcomes on real repositories. Validate the serialized byte size while preserving valid JSON, coverage status, counts, and the report reference. The response can shorten finding or evidence previews and show the number returned. Complete evidence remains available by query or in the report.

The complete record, summary, evidence queries, and recheck share the check identity. Persist the complete record before returning a reference to it. Repair proposals, reviewed revisions, and write-conflict protection use the shared change flow. This note refines Check output and persistence in the [workspace Harness application architecture](2026-12-09-harness-rsi-application-architecture.en.md). The [basic check proposal](../product/2026-12-09-workspace-harness-checks.en.md) owns rule and host coverage.

## Alternatives considered

- Returning every finding in one response is easy for downstream tools to consume, but output grows with workspace size and can exceed transport limits or exhaust an agent's context.
- Pagination caps each response, yet locating a specific issue may require reading multiple pages sequentially; querying saved records by criteria or ID fits how agents gather evidence.
- Raising the hard limit accommodates larger responses while still forcing the agent to process all findings; returning only a report path shrinks stdout, but can force the agent to read the entire report to locate one issue.

## Acceptance criteria

- Check a real Wombat worktree and verify the host roots, explicit Skill source roots, scanned scope, and coverage gaps. In a temporary copy, introduce a broken second-level workflow reference. Verify the source line and missing path, then restore it and recheck.
- Check a fixture that exceeds the former document and finding limits and yields a report larger than 2 MiB. The CLI still returns one schema-valid UTF-8 JSON object under 2 MiB, with the default summary meeting its smaller byte budget. Reconcile the complete record, status totals, and returned count. Distinguish scope gaps from findings retained in the report.
- Query evidence by path, rule, status, and `findingId` for the same `checkId`. After the worktree changes, the query still matches the saved record, and recheck recognizes the new state. Verify recheck for a finding present only in the report and verify that full recheck reports new, resolved, open, and unmatched findings.
- Simulate cancellation or a report write failure and verify a clear CLI outcome. A successful response requires a readable complete record. Existing check records remain usable for recheck, and the shared change flow still refuses conflicting writes.

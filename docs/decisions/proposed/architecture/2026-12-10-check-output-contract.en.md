# Decision note: Inspection results and evidence queries

[中文](2026-12-10-check-output-contract.md) | English

Status: proposed

## Problem

Check previously stopped traversal at 96 Markdown documents and cut off results at 180 findings. A check of the Wombat repository hit both limits, leaving returned findings unable to show whether the remaining documents had been inspected. Meanwhile, the CLI enforces a hard 2 MiB JSON output limit, and even results within that transport limit can consume a large share of an agent's context. Scan completion, stdout display size, and access to full evidence therefore need separate signals.

## Proposal

Define the inspection interface under the [inspection model](2026-12-09-harness-rule-catalog.en.md) and [core plugin service contracts](2026-12-13-core-plugins.en.md). Accept only typed references from the new model. Provide no aliases, conversions, or migrations for legacy operations, IDs, or record formats. Report unsupported records and preserve their files. Start a new inspection when a current result is needed.

Inspection stores the complete result and returns a bounded summary to the Agent. Include scope, coverage gaps, status totals, and priority findings. Each preview retains the problem, location, `FindingRef`, and a repair entry when available. Show coverage gaps and confirmed issues first, followed by unconfirmed items that affect the conclusion. Count passes by default. Group references to the same missing target for display while keeping evidence for each source available separately.

| Service operation | Result and boundary |
|---|---|
| `inspection.inspect` | Save the result for the selected scope. Return a summary, an `InspectionResultRef`, the full report location, and the number of findings returned. |
| `inspection.read` | Query by path, rule, or status using an `InspectionResultRef`, or retrieve one finding's evidence using a `FindingRef`. Check workspace, authorization, and record ownership. Apply an output budget and report matched and returned counts. Read the original record without rescanning or paging. |
| `inspection.recheck` | Collect fresh facts for the referenced result or finding. Create a separate result that references the original. A full recheck summarizes new, resolved, persistent, and unmatched findings. Findings present only in the full report remain eligible for recheck. |

The configuration host and explicitly selected entries define the scan scope. Check that local references exist and follow materials that an explicit workflow step depends on. For ordinary reading links, check existence and use the purpose of the reference to decide whether to inspect the target's contents. Maintain path boundaries, cycle detection, deduplication, and explicit records of unreadable inputs. Remove the fixed document and finding counts for the entire check. Report coverage gaps separately. An empty result excerpt still requires checking scan completion and the totals in the full record.

Keep 2 MiB as the CLI transport limit. Set a much smaller default UTF-8 byte budget for agents and calibrate it using output sizes and task outcomes on real repositories. Validate the serialized byte size while preserving valid JSON, coverage status, counts, and the report reference. The response can shorten finding or evidence previews and show the number returned. Complete evidence remains available by query or in the report.

Return references only after committing the result. The Workspace change service owns repair proposals, review, and conflict protection. This decision details inspection output and persistence in the [workspace Harness application architecture](2026-12-09-harness-rsi-application-architecture.en.md). The [basic inspection proposal](../product/2026-12-09-workspace-harness-checks.en.md) owns rule and host coverage.

## Alternatives considered

- Returning every finding in one response is easy for downstream tools to consume, but output grows with workspace size and can exceed transport limits or exhaust an agent's context.
- Pagination limits each response but can require users to read several pages to find an issue. Queries by criteria or reference give agents direct access to the original evidence.
- Raising the hard limit accommodates larger responses while still forcing the agent to process all findings; returning only a report path shrinks stdout, but can force the agent to read the entire report to locate one issue.

## Acceptance criteria

- Check a real Wombat worktree and verify the host roots, explicit Skill source roots, scanned scope, and coverage gaps. In a temporary copy, introduce a broken second-level workflow reference. Verify the source line and missing path, then restore it and recheck.
- Check a fixture that exceeds the former document and finding limits and yields a report larger than 2 MiB. The CLI still returns one schema-valid UTF-8 JSON object under 2 MiB, with the default summary meeting its smaller byte budget. Reconcile the complete record, status totals, and returned count. Distinguish scope gaps from findings retained in the report.
- Query the same result by path, rule, status, and finding reference. After the worktree changes, queries still return the original record. Recheck creates a new reference and reflects the current state. Verify recheck for a finding present only in the full report. A full recheck distinguishes new, resolved, persistent, and unmatched findings.
- Simulate cancellation or a report write failure and verify a clear CLI outcome. A successful response requires a readable full record. Failure leaves committed records in the same format intact. The change service still rejects conflicting writes.
- Legacy requests, old IDs, and unsupported record formats cannot trigger fallback reads, conversion, overwrites, or implicit rescans. Reject references from another workspace and findings that do not belong to the specified result.

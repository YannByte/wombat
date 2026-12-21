# Decision Note: Review results in the CLI

[中文](2026-12-19-cli-reporting.md) | English

Status: implemented

## Problem

The [offline report](../../rejected/architecture/2026-12-12-local-review-report.en.md) required a separate model for evidence, diffs and suggested commands. A saved page could show an obsolete revision after the project changed.

## Decision

Use the [CLI](../../../guides/cli.en.md) to query the record owner. Use `report` for summaries, `view` for check findings and `change review` for revision diffs. The CLI formats text or JSON. Reading a result grants no permission to apply a revision.

## Alternatives considered

A standalone HTML page made long comparisons easier to browse. It also required file output, browser support and separate checks for private evidence and stale commands.

## Consequences and verification

Remove the HTML plugin, its protocol action and its CLI options. Keep local JSON evidence for checks and Skill evaluations. CLI tests verify that removed options fail. Integration tests check run selection, summaries and read-only revision review.

The [run review proposal](../../proposed/product/2026-12-20-run-review.en.md) would allow read-only HTML snapshots on request. It retains CLI queries and authorization boundaries. This decision applies until delivery of that proposal.

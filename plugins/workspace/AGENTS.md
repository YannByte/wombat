# Workspace instructions

Follow [plugin instructions](../AGENTS.md) and [Harness assets](../../docs/decisions/proposed/architecture/2026-12-13-harness-assets.en.md) and [Inspection](../../docs/decisions/proposed/architecture/2026-12-09-harness-rule-catalog.en.md).

- Own Tasks, Cases, Suites, Fixtures, Lessons, revisions and receipts. Use Runtime, the protocol, static Agent facts and assigned storage. Keep source sessions read-only.
- Accept verified references through the trusted entry. Never query Inspection, Evaluation or Improvement storage. Distinguish a declared asset from actual loading.
- Verify approval, revision, dependencies and file fingerprints under the write lock. Check stale evidence, recovery, replay and undo after a user edit. See the [Workspace reference](README.md).
- Get native layout, precedence and discovery from the selected Agent. Provide versioned facts and their origins to Inspection. Leave verdicts and rechecks to Inspection.

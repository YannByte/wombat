# Workspace instructions

Follow [Harness assets](../../docs/decisions/proposed/architecture/2026-12-13-harness-assets.en.md) and the [Workspace reference](README.md).

- Own Tasks, Cases, Suites, Fixtures, Lessons, revisions and receipts. Use Runtime, protocol, Agent capabilities and assigned storage. Keep source sessions read-only.
- Obtain layout, precedence and discovery from the selected Agent. Supply versioned facts and origins to Rules. Leave verdicts and rechecks there. Distinguish declarations from observed loads.
- Receive verified references through the trusted entry. Never query another owner’s storage.
- Under the write lock verify execution scope, revision, dependencies and file fingerprints. Test stale evidence, crash recovery, replay and undo after a user edit.

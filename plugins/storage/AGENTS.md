# Storage instructions

Follow [workspace storage](../../docs/decisions/proposed/architecture/2026-12-13-workspace-storage.en.md).

- Bind a record port per owner. Keep the database outside the project. Verify identity, paths, permissions and storage version before access.
- Case, Suite and Lesson files define current content. Frozen snapshots serve existing runs. Never reconstruct one from a competing copy.
- Keep file, lock, lease and transaction helpers internal. Transaction callbacks must be synchronous.
- Test stale writes, rollback, owner isolation, symlinks, crash recovery and unsupported versions. Preserve source records.

# Storage instructions

Follow [plugin instructions](../AGENTS.md) and [workspace storage](../../docs/decisions/proposed/architecture/2026-12-13-workspace-storage.en.md).

- Bind a separate record port for each owner. Keep the database outside the project. Check identity, paths, permissions and storage version before use.
- Preserve editable Case, Suite and Lesson files as the current definitions. Frozen snapshots serve existing runs. Never rebuild one source of truth from a competing copy.
- Keep transaction callbacks synchronous. Check stale writes, rollback, owner isolation, symlinks, crash recovery and unsupported versions without modifying source records.
- Keep file, transaction, lock and lease helpers inside the storage implementation.

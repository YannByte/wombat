# Decision note: A dedicated Wombat workspace per project

[中文](2026-12-12-wombat-workspace.md) | English

Status: proposed

## Problem

Wombat works with document, reporting, and software projects. A workspace may have no Git repository. Projects with identical names can serve different users or tasks. Each target needs a separate local location to prevent cross-project reuse, private data entering project repositories, and duplicate initialization through path aliases.

## Proposal

Each target project has one private workspace outside the project. This decision owns location, identity, and path isolation. The [Storage decision](2026-12-13-workspace-storage.en.md) supersedes the original layout and defines asset files, snapshots, database records, and publication order.

### Location and identity

The default root is `~/.wombat/`. Set `WOMBAT_DATA_HOME` to choose a different root. The root holds user preferences in `config.json`, a rebuildable public cache in `cache/`, and projects in `workspaces/`. It needs no global workspace registry or cross-project business database.

1. Resolve the real path of the target project root. Use a readable project name and a short SHA-256 digest of the path to locate `workspaces/<slug>-<hash>/`. Aliases of a real path resolve to one location.
2. Serialize initialization per project. On creation, generate a stable workspace ID. Store it with the real root path, creation time, and identity evidence in the project database. Check identity on reopen. If a digest collides, identity differs, or metadata is damaged, stop and report the conflict. Preserve existing files.
3. Never reconnect a moved project by name alone. Reassociation requires an explicit target, identity checks, and confirmation. A directory display name change leaves the workspace ID unchanged.

### Isolation and sharing

Check resolved locations before creating directories, locks, or files. Reject data roots and workspace subpaths that enter the project or escape authorized locations through symbolic links. Use `0o700` for directories and `0o600` for files or equivalent private permissions on the platform. Apply the same boundary to assets, the database and its auxiliary files, reports, and temporary paths.

Keep tasks, conversations, fixtures, and deliverables in private local directories under the [privacy rules](../../../reference/privacy.en.md). Export redacted materials only to an explicit user-selected location after checking paths and credentials.

## Alternatives considered

- **Directory inside the project.** Private tasks and trial evidence could enter project Git.
- **One shared directory for all projects.** This requires extra separation of provenance, locks, and access scopes. Isolation by real project still allows centralized browsing and per-project backups.

## Acceptance criteria

1. Test projects without Git, identical names, path aliases, and concurrent initialization. Each project gets one identity. Projects with the same name stay separate.
2. Point a custom root or a linked subdirectory into the project. Reject it before the first write. Verify private permissions and explicit redacted export.
3. Simulate path digest collisions, project moves, and damaged metadata. Prevent automatic reassociation, overwrites, or deletion of existing data.

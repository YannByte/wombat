# Decision note: Workspace asset files, immutable snapshots, and SQLite

[中文](2026-12-13-workspace-storage.md) | English

Status: proposed

The [package ownership decision](../../implemented/architecture/2026-12-22-package-ownership.en.md) specifies the host and Runtime boundaries.

## Problem

Users and Agents can edit a monthly report case directly. If SQLite also holds the current definition, which copy should the next evaluation use when they disagree? Reading the current file on resume could introduce a changed case into an ongoing comparison. Users can also edit lessons, but approval applies only to the version reviewed.

## Proposal

The later [Diagnosis plugin decision](2026-12-21-diagnosis-plugin.en.md) takes over the check storage port and historical records previously assigned to Rules. Storage isolation and version safeguards still apply.

Each [project workspace](2026-12-12-wombat-workspace.en.md) uses one SQLite database and local files. Read current definitions from asset files, past execution inputs from frozen snapshots, and run state and scope records from the database. This decision supersedes the storage layout and compatibility requirements of the project workspace decision. Initialize a fresh store. Do not read, convert, or migrate legacy formats. Preserve user data.

### Data ownership

Runtime defines common transaction, record, file read, probe and lease interfaces. Each consumer defines the file operations that it needs, such as publishing a check, sealing a trial or saving a report. Storage provides these ports separately through Cordis. A new business file affects only the consumer and its storage implementation. Each business plugin has access only to its own storage port.

```text
workspaces/<slug>-<hash>/
├── workspace.db
├── cases/           monthly-report.yaml
├── suites/          regression.yaml
├── lessons/         formula-check.md
├── fixtures/
├── artifacts/
│   ├── tasks/
│   ├── snapshots/
│   ├── revisions/
│   └── trials/
├── reports/
└── tmp/
```

| Data | Authority | Access rules |
|---|---|---|
| Current assets | One YAML file per Case or Suite and one Markdown file with YAML front matter per Lesson. Fixture files live in `fixtures/`. | Users and Agents can edit them. Workspace scans, parses, and validates on demand. The database keeps no copy of current definitions. |
| Frozen content | `artifacts/snapshots/` and `artifacts/revisions/` | Preserve the definitions and inputs used by runs, complete candidates, and original content required for undo. Never modify published files in place. |
| Real task materials | `artifacts/tasks/` | Workspace captures selected content authorized for reproduction or retention. Stable Agent originals can be referenced read-only on demand. Report missing references or changed digests without substituting current files. |
| Trial materials | `artifacts/trials/` | Evaluation retains complete observable traces, commands, tool outputs, and deliverables per trial. The proposer reads authorized materials on demand. Display and transport budgets limit previews only. |
| Structured records | `workspace.db` | Store identities, references, state, execution scope, and business decisions. Each module uses only its own storage ports. |
| Display and temporary files | `reports/` and `tmp/` | Generate reports from committed records. The execution scope releases temporary copies after archiving required materials. |

Workspace resolves Harness assets from the project and Agent on demand. It preserves materials for rechecks, reproduction, or undo without continuously mirroring the target Harness. The first version needs no file watcher, two-way synchronization, or persistent asset index. Any future query index must be rebuildable from files.

### Asset identity and freezing

1. **Read the current definition.** A stable `id` in the file identifies the asset. The file name only locates it. Workspace computes the content version as the SHA-256 digest of the exact bytes read. Renaming preserves identity. Changing the body or metadata changes the digest. Duplicate IDs, parse failures, and references outside the permitted scope block use of affected assets. Never fall back to a cache or historical version.
2. **Save edits.** Before writing, Workspace checks the version read and target preconditions. Report a conflict if concurrent edits change the preconditions and preserve user files. After validation, publish atomically within the same file system. Validate direct edits on the next read.
3. **Freeze a run.** Plans record exact asset references and snapshots. For a Suite, freeze its definition, resolved Case membership and versions, authorized inputs, and fixtures together. Verify the bytes copied. If drift occurs during capture, stop and retry or report a conflict. Execution, resume, and historical review use the corresponding snapshots. Recheck authorization, dependencies, and other conditions that must still hold.
4. **Confirm a lesson.** SQLite records the workspace, Lesson ID, approved content digest, confirmation time, and evidence references. Statements in the file cannot grant approval. Check the reviewed version again before committing confirmation. A changed version requires fresh approval. Before reuse, verify scope and evidence under the [lesson rules](2026-12-12-harness-rsi-orchestration-and-reflection.en.md).

For example, a user edits the amount check after plan A freezes a monthly report case. Plan A still references its snapshot. New plan B freezes the updated file. If the file is later removed, the original snapshot remains available for review. Report missing or damaged snapshots as evidence gaps.

### One database with separate record owners

Runtime uses Cordis to load the Local Storage plugin. It supplies the [core plugins](2026-12-13-core-plugins.en.md) and the trusted application host with the ports they need. They share the SQLite and file access implementation. Modules cannot query one another's tables or bypass public services to read materials.

| Owner | Database records |
|---|---|
| Workspace | Workspace identity, real task execution records and corrections, source and material references, changes and revision references, write intents, receipts, lesson approvals, and reasons for invalidation. |
| [Diagnosis](2026-12-21-diagnosis-plugin.en.md) | Diagnosis records and immutable check results with targets, rules, fact fingerprints, coverage, findings and recheck references. |
| Evaluation | Plans, evaluation and suite runs, allocations, usage and checkpoints, trials, assessments, comparisons, and execution material references. |
| Improvement | Explorations, attempts, budgets and method checkpoints, with related proposals, composition decisions, optional selections and reflections. Keep only references to revisions and trials. |
| Operation records | Under [noninteractive execution](2026-12-18-noninteractive-execution.en.md), each owner stores the operation ID, scope, input digest and result reference. Remove the separate approval queue. Agents manage conversations. Runtime keeps no separate business history. |

Use short transactions for related state within a module. Keep model calls, Agent processes, and large file copies outside transactions. Cross-module calls use operation IDs and return references only after commit. Services pass an ArtifactRef with a material ID, content digest, and byte count. The owning module resolves the location and checks authorization, ownership, and integrity.

### Run leases and concurrent updates

Evaluation and Improvement manage their own [run state](2026-12-13-core-plugins.en.md) through storage ports. On start or resume, acquire an exclusive Lease for the run in a short transaction. Store the lease ID, process ID, process start evidence, and expiry. The holder renews periodically and commits final progress and releases the lease on pause or termination. Lease expiry uses wall time. [Runtime timing rules](2026-12-13-cordis-host-plugins.en.md) govern cumulative active time separately.

After confirmed process exit or lease expiry, reconcile the interrupted interval, child runs, and in-flight operations before taking over with a fresh lease. PID aids liveness checks but cannot establish process identity. Takeover does not automatically repeat Agent calls. Verify a valid lease ID and expected state version before advancing, renewing, or committing results. Reload on version conflict. Reject late results from previous holders. A cancellation request can be recorded independently and grants no right to advance the run.

Update reservations, allocations, and settlements in short transactions with their owning run. Before dispatch, record the operation ID, input fingerprint, and reserved slots. Record actual consumption once the Agent confirms startup. Hold slots when dispatch cannot be verified. Commit child results and parent receipt separately. Recover results by original operation ID and settle idempotently. The database cannot guarantee exactly one external model invocation.

### Publication, recovery, and retention

For immutable materials that must persist, write and validate files in `tmp/`. Publish them to a distinct final location on the same file system. Then commit the business record and material references in a SQLite transaction. The transaction covers database updates only. Writes to the real project and undo follow the separate [revision and receipt flow](2026-12-13-harness-assets.en.md).

[Role handoffs](2026-12-22-host-native.en.md) reuse snapshots, digests and transactions. Storage isolates instructions, inputs, evidence and answer references by project and owner. It exposes publication, verification and read ports as needed. Business plugins own pending state and answer acceptance. Across processes, verify committed records by original ID. Stop affected work if materials are missing or replaced. Neither interface can bypass the owner to read handoff directories.

| Interruption | Recovery |
|---|---|
| During writing or validation | Keep verifiable partial materials, mark the interruption, and exclude them from completed outputs. |
| Files published before record commit | Verify the operation ID, target, and digests before completing the commit. Leave files unreferenced if ownership is uncertain. |
| Response lost after commit | Return the original reference for the same operation. Never repeat execution or commit. |
| Referenced file missing or damaged | Keep historical records, mark the material unavailable, and reject any resume, reassessment, or undo that depends on it. |

Retain user assets and required business records for the long term. Keep full execution materials locally by default. The first version does not automatically reclaim persistent materials. Before releasing any material, check references for run recovery, revisions, undo, lessons, and frozen fixtures. Protect materials still in use. Back up the database consistently with the files it references.

## Alternatives considered

- **Files only.** Easy to inspect, but concurrent runs, approvals, idempotent operations, and checkpoints would require coordination across files.
- **SQLite only.** Transactions simplify updates but add steps for manual edits and direct access to large deliverables. Separate storage requires handling interruptions between file publication and database commit.
- **Content-addressed object store.** Deduplication would require reachability and reclamation rules. Organize files by record and allow explicit reuse of verified snapshots. The first version needs no global deduplication, general-purpose ORM, or background service.

## Acceptance criteria

1. Rename, edit, remove, and copy a Case. Verify identity, fingerprints, missing assets, and duplicate ID handling. Preserve concurrent edits. Removing rebuildable caches leaves all definitions readable.
2. Change Suite membership, cases, inputs, or fixtures after freezing. The original run and resume use the original snapshots. New plans read new definitions or report drift. After snapshot tampering, never fall back to current files.
3. Edit a Lesson's body and front matter before and after confirmation. Reject stale approvals and self-approval in files. Preserve earlier approvals and prevent reuse of unapproved versions.
4. Interrupt before and after material publication and database commit. Verify partial outputs, unreferenced files, and idempotent recovery. Concurrent executions keep materials isolated. Short summaries preserve authorized access to full traces.
5. Initialize an empty directory and complete checks, evaluation, improvement, and undo. Verify port isolation, continuation across requests, backup recovery, and reference protection. Report unsupported storage versions and leave original files unchanged.
6. Let two processes resume the same run concurrently. Only one may advance. Exercise process exit, PID reuse, lease expiry, and late commits by the old holder. Interrupt before dispatch, after Agent acceptance, and before parent settlement. Check slots, elapsed time, references, and unresolved operations.
7. Archive selected real tasks separately from controlled trials and leave source sessions read-only. After source removal, verify captured snapshots and report gaps for reference-only materials. On resume, check the original scope and current permissions without trusting a previous success flag.

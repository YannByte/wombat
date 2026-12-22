# Decision Note: use the Maintenance plugin for managed installations

[中文](2026-12-22-maintenance-plugin.md) | English

Status: proposed

## Problem

The startup cache, installation check and updater in the former `apps/cli/` each read installation paths and version pointers. The check generated messages. The updater downloaded, verified and extracted archives and switched versions. Moving this code into the [interface plugin](../../implemented/architecture/2026-12-22-cli-plugin.en.md) would retain installation write access in the interface. Other interfaces would need to repeat the eligibility checks.

## Proposal

Add a built-in capability plugin in `plugins/maintenance/` (`@wombat/maintenance`). Ship it with the CLI. It maintains only Wombat’s managed installation. The install script still handles initial installation. Keep the distribution channel, platforms and checks in the [archive and atomic upgrade decision](../../implemented/architecture/2026-10-04-github-release-distribution.en.md).

### Calls and permissions

The application host selects the implementation under the [plugin package rules](2026-12-19-plugin-packages.en.md). It supplies the trusted runtime entry and release source. The CLI passes user choices through declared operations. It uses structured results to display messages, emit JSON and return an exit code. The interface cannot specify an installation root, download URL or extraction command.

| Command | Maintenance responsibility | Permitted effects |
|---|---|---|
| `wombat system doctor` | Check the installation, PATH and runtime. Distinguish source trees, unmanaged copies and managed installations. | Read local state only. No network access or repairs. |
| `wombat system update --check` | Check the installed version and release information for the target platform. | Read release metadata. Do not download archives or switch versions. |
| `wombat system update` | Recheck the managed installation. Verify and prepare the requested version. Switch the active version. | Only an explicit update can modify the installation. A check grants no write permission. |

Under the [separate CLI proposal](2026-12-22-native-cli.en.md) and [host distribution decision](2026-12-22-native-distribution.en.md), maintain the user CLI and Native independently. The host installs, enables, disables and removes host-managed Plugins. Maintenance leaves host caches, marketplaces and activation settings untouched. For standalone Skills or managed `wombat-native` installations, the application obtains trusted targets for the selected host. Maintenance checks receipts, ownership, digests and compatibility. Report entry and executable status separately. Mark unverifiable states as unknown. Local checks are offline. Installation, updates and removal each require an explicit request.

Compose local checks, release queries and updates separately within one package. The host and plugin share a standalone function that identifies the installation without writing to it. The host can use it to locate the compilation cache at startup without loading maintenance components. Start normally if the cache is unavailable. Before an update, verify the entry, directory ownership and current pointer again. A cache path grants no update permission.

Maintenance reads no task history and needs no workspace database, Agent or model. Diagnosis owns Harness checks. Evaluation owns human review under `system review`. If a maintenance capability is missing, report it only for affected operations. Help, diagnosis, evaluation, improvement and existing result queries retain their own prerequisites.

### Failure and recovery

Limit release metadata and archive downloads by the remaining time and size limits. Check the target, source, size, checksums and archive paths. Extract into an isolated temporary directory. Verify the entry, runtime and version identity. Verify existing directories before reuse. If the pointer changes before the switch, stop and preserve the other process’s update.

The update takes effect when the version pointer switches successfully. On failure or cancellation before the switch, remove temporary files for this attempt and preserve the working version. If the switch fails, restore the original pointer. If restoration fails, report the actual state and recovery steps. After a switch, retain the previous version. Clean up only older versions with verified ownership. Report cleanup failures separately. Release download streams, child processes and temporary resources on cancellation or exit.

## Alternatives considered

- Keeping maintenance in the CLI saves a composition step but gives the interface responsibility for both presentation and installation writes.
- A separate plugin per command would duplicate installation identity and version switching rules. Several components in one package allow separate permissions. Each component needs tests for independent use.

## Acceptance criteria

1. Test all three commands with an isolated installation and a substitute release source. Cover offline use, missing workspaces and missing Agents. Check text, JSON, exit codes and actual file and network access. Help loads no maintenance component.
2. Prevent switches for source trees, pointer mismatches, wrong platforms, corrupt archives, unsafe paths and oversized downloads. Simulate cancellation, concurrent updates, switch failure and cleanup failure after a switch. Check the running version, retained directories and recovery instructions.
3. Repeat the command tests with a replacement maintenance implementation. Local checks still work without the update component. Removing the entire plugin leaves unrelated operations and business run fingerprints unchanged. Remove duplicate maintenance code and old forwarding entries from the CLI.
4. On each supported release architecture, test checks, upgrades between versions and restart from an installed archive. Verify local installation and the public release source separately. A test double cannot establish public download availability.
5. Check, update and uninstall managed components in a Native-only installation. Simulate incompatible Skill and executable versions. Verify that the previous combination works. With both interfaces installed, remove either one and verify that the other retains its files and valid receipts.

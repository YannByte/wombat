# Decision Note: Deliver one official Wombat Skill

[中文](2026-12-22-agent-skill-delivery.md) | English

Status: proposed

## Problem

An Agent with shell access can call Wombat, but users must know its name first. Copying a prompt into each conversation can omit trigger conditions and authorization limits. The earlier host plugin made CLI installation depend on marketplace sources, caches and host versions. A broken unrelated source could block updates.

## Proposal

[Host Native](2026-12-22-host-native.en.md) uses the official `wombat` Skill to guide conversation. The [separate CLI proposal](2026-12-22-native-cli.en.md) supersedes the original plan to invoke the user CLI. Users can select the standalone user CLI, Native for a selected host or both. The [conversation decision](../product/2026-11-20-harness-improvement.en.md#entry-points) defines the lightweight entry prompt, five scenarios and activation tests.

This proposal supersedes only the exclusion of official Skill distribution, installation and acceptance in the [CLI-only decision](2026-12-17-cli-only.en.md). Keep the execution boundary and independent delivery of the [built-in CLI plugin](../../implemented/architecture/2026-12-22-cli-plugin.en.md). The later [host distribution decision](2026-12-22-native-distribution.en.md) permits host plugins for Native and supersedes the fixed standalone Skill requirement. The file layout below uses a single entry as the baseline. Standalone Skill installation rules apply only to that distribution. Keep legacy installation flags removed.

### Guide ownership

The original proposal served version-specific manuals from the CLI to prevent obsolete flags after an upgrade. The [scenario guide decision](2026-12-22-skill-references.en.md) supersedes that arrangement. The official Skill ships `SKILL.md` and five business guides under `references/`. The build includes host guidance maintained by the corresponding Agent plugin. The CLI retains its existing help and structured output.

### Installation and updates

- Publish verifiable Skill files separately. Identify the version, content digest, compatible `wombat-native` version range and verified hosts. Start acceptance with Codex. Verify each additional host before listing support.
- For standalone Skills, install only in the selected host’s permitted user location. CLI-only installation leaves host configuration untouched and does not inspect it. Neither path changes project instructions or overwrites a custom Skill with the same name.
- Reinstalling the same version creates no duplicate. Check origin, compatibility and local edits before updating. Preserve user files on conflict and explain recovery. Remove only unchanged files that belong to this installation.
- Report user CLI and Native installation results separately. Preserve the previous working combination if Native installation or update fails. Offer a separate retry. Stop dependent operations and explain recovery if a compatible executable is missing.

### Runtime boundaries

The host discovers and loads the Skill. The current Agent reads a bundled guide when needed and calls named `wombat-native` operations under [caller authorization](2026-12-18-noninteractive-execution.en.md). Reading a guide starts no business operation, reads no project history and sends no project material to a model.

Manage the official Skill separately from repository development Skills and the user's target Skills. Installing the official Skill leaves the project under test unchanged. Loading it in the caller must not inject extra instructions into isolated trials. If users explicitly evaluate the official Skill, record the version under test and prevent recursive improvement runs.

## Alternatives considered

- Keep only a prompt to copy. Installation stays simple, but the prompt cannot provide host discovery in a new session.
- Restore the bundled plugin. This reuses host integration but restores marketplace dependencies and recovery costs to CLI installation.
- Package the Native interface as an optional Skill. This preserves standalone CLI installation but requires separate checks of host discovery, file integrity and version compatibility.

## Acceptance criteria

1. Install, update and run the standalone CLI without a host and with a broken marketplace source. Verify no marketplace access or host configuration changes. Default static diagnosis calls no model.
2. Install Native for a selected host and check `wombat-native` compatibility. For the single-entry baseline, check that the entry file, five business guides and applicable host guidance belong to one Skill version and contain no executable scripts. In new sessions, test explicit invocation, conversational naming, implicit activation and negative cases as specified in the product decision. Files on disk cannot establish loading.
3. Cover repeat installation, name conflicts, local edits, incompatible versions, interrupted updates, retries and removal. Verify that user content survives and Skill failures leave the standalone CLI usable.
4. For the same independent experiment, compare terminal and Skill invocations for scope, model, run budget, inputs and evidence. Verify that trials receive no extra instructions. Both paths require separate authorization for apply and undo.

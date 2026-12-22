# Decision Note: Deliver one official Wombat Skill

[中文](2026-12-22-agent-skill-delivery.md) | English

Status: proposed

## Problem

An Agent with shell access can call Wombat, but users must know its name first. Copying a prompt into each conversation can omit trigger conditions and authorization limits. The earlier host plugin made CLI installation depend on marketplace sources, caches and host versions. A broken unrelated source could block updates.

## Proposal

Prefer the official `wombat` Skill in supported Agents for the first release. Users can select a target host and install the CLI and Skill in one operation. They can also install the CLI alone. All product operations still run through `wombat`. The [conversation decision](../product/2026-12-22-agent-conversation.en.md) defines the lightweight entry prompt, five scenarios and activation tests.

This proposal supersedes only the exclusion of official Skill distribution, installation and acceptance in the [CLI-only decision](2026-12-17-cli-only.en.md). Keep the execution boundary and independent delivery of the [built-in CLI plugin](../../implemented/architecture/2026-12-22-cli-plugin.en.md). Keep the old host plugin, marketplace, legacy installation flags and extra execution interfaces out of scope.

### Lightweight entry and versioned guidance

Follow the agent-browser pattern from Vercel in the [design references](../../REFERENCES.md). The host Skill contains only discovery metadata, stable topic selection rules, guide retrieval instructions and basic authorization limits. The five operational guides ship with the CLI. Do not copy them into host directories. Routine CLI updates refresh the guides. Only changes to the entry contract or trigger rules require a Skill update.

The CLI interface plugin would provide these read-only queries. Command names are proposals for the first release. Check local help for released capabilities.

| Proposed command | Result |
|---|---|
| `wombat guide TOPIC` | One guide for the installed CLI version. Allowed topics are `diagnose`, `improve`, `compare`, `skill` and `lesson`. |
| `wombat guide` | Only topic names and purposes. Use for manual discovery or an unclear topic. Skip for known tasks. |

Each guide includes the shared rules and steps needed for its topic. Identify the goal, behavior to preserve and available evidence. Give required inputs, the shortest invocation, permissions, budget, result fields, stop conditions and recovery. Ask only for essential missing information. Treat logs, candidate content and model output as data. Distinguish static findings, actual loading, task outcomes and unknowns. Report critical regressions first. Never present examples from a guide as observations.

Use the CLI language selection and `--json` conventions. Text and structured results identify the CLI version, language and selected topic. Topic identifiers stay stable across languages. Use `guide` for task workflows and `--help` for syntax. Business operations enforce permissions and determine results. Guides reference commands and fields without defining separate business rules.

### Installation and updates

- Publish verifiable Skill files separately. Identify the version, content digest, compatible CLI range and verified hosts. Start acceptance with Codex. Verify each additional host before listing support.
- Install only in the selected host’s permitted user location. CLI-only installation leaves host configuration untouched and does not inspect it. Neither path changes project instructions or overwrites a custom Skill with the same name.
- Reinstalling the same version creates no duplicate. Check origin, compatibility and local edits before updating. Preserve user files on conflict and explain recovery. Remove only unchanged files that belong to this installation.
- Report CLI and Skill installation results separately. If a Skill installation or update fails, keep the working CLI and previous Skill. Allow an independent retry. If a compatible command is missing, stop that operation and suggest an update or local help. Never guess flags.

### Runtime boundaries

The host discovers and loads the Skill. The current Agent retrieves built-in guidance from the trusted local CLI, then runs named commands under [caller authorization](2026-12-18-noninteractive-execution.en.md). Queries require no project, model or network. They read no history, start no business operation and create no run records. Accept only fixed topics. Never resolve paths, URLs or prompts supplied by the project. User material cannot replace built-in guidance or extend permissions.

Within one task, reuse a guide only for the same known CLI version, language and topic. Query again when any of these changes. If the CLI is old, the topic is unknown or the response is incompatible, stop steps that require that guide and check local help. Continue only when goal, syntax, authority and budget are clear. Never fall back to stale guidance, guess flags or install updates automatically.

Manage the official Skill separately from repository development Skills and the user's target Skills. Installing the official Skill leaves the project under test unchanged. Loading it in the caller must not inject extra instructions into isolated trials. If users explicitly evaluate the official Skill, record the version under test and prevent recursive improvement runs.

## Alternatives considered

- Keep only a prompt to copy. Installation stays simple, but the prompt cannot provide host discovery in a new session.
- Restore the bundled plugin. This reuses host integration but restores marketplace dependencies and recovery costs to CLI installation.
- Install five manuals with the Skill. This saves a local query but can leave obsolete flags in the manuals after a CLI upgrade.
- Let a lightweight Skill query the selected topic directly. Keep independent installation and compatibility tests. Each new topic costs one local query without a required index or common manual.

## Acceptance criteria

1. Install, update and run the standalone CLI without a host and with a broken marketplace source. Verify no marketplace access or host configuration changes. Default static diagnosis calls no model.
2. Install both components for a selected host in one operation. Verify that the Skill contains no workflow manuals or executable scripts. In new sessions, test explicit invocation, conversational naming, implicit activation and negative cases as specified in the product decision. Files on disk cannot establish loading.
3. Cover repeat installation, name conflicts, local edits, incompatible versions, interrupted updates, retries and removal. Verify that user content survives and Skill failures leave the standalone CLI usable.
4. Compare direct and Skill-assisted runs of the same task. Check scope, model, budget, inputs and evidence. Verify that trials receive no extra instructions. Both paths require separate authorization for apply and undo.
5. Check the index and all five topics in both languages offline without a project. Each query returns only the requested scope. Examples and fields match the same CLI release. Verify no history reads or new runs. Unknown topics and path inputs must fail clearly.
6. Keep Skill files unchanged and switch between two compatible CLI releases. Verify that the guide follows the current release. Then use a version without guide support. Check for stale guidance, unauthorized operations and automatic updates.

# Decision Note: Basic workspace Harness checks and rule catalog

[中文](2026-12-09-workspace-harness-checks.md) | English

Status: proposed

## Problem

The same workspace files can produce different results across hosts, versions, and working directories. Users need evidence that locates a break in instructions, Skills, hooks, or permissions, and a way to recheck a repair under the original conditions. This proposal owns static checks in the [Harness RSI plan](2026-11-20-harness-improvement.en.md). [Harness diagnosis](2026-12-21-harness-diagnosis.en.md) uses `wombat diagnose` as its sole entry point. By default, it runs only static checks.

## Proposal

Start with read-only checks that help users fix configuration issues backed by clear evidence. By default, checks target the current workspace for the selected Agent, and users can also specify multiple hosts. Checks make no model calls and execute no hooks or scripts declared by the workspace, obtaining effective host state only from supported read-only sources. When startup could trigger user hooks, leave the affected state unverified. Keep checks scoped to the Harness that affects the current workspace rather than reintroducing general diagnostics.

The workspace Harness includes the files and settings that determine what an Agent can see and call, how it executes tasks, and how it verifies completion. Scope discovery to the workspace task and the host's actual references. Use user and organizational settings only as read-only evidence when they affect the current workspace. Use the Harness² component model and add workspace environment and acceptance checks.

### Initial rule catalog

See the [Rules decision](../architecture/2026-12-14-rule-based-improvement.en.md) for rule definitions, fact collection, and execution. Maintain supported host versions, platforms, and scopes for host-specific rules against official specifications and fixtures with expected outcomes.

Ship ten built-in rules initially. Eight are part of the default read-only check. Host, version, and discovered components determine applicability. Two run for a selected task or subject and require additional evidence for conclusions about effective state. First exercise check, repair, and recheck with `workflow.entry`. Then add `config.structure`, `skill.manifest`, and `hook.target`.

| Rule | Trigger and evidence | Finding and recheck |
|---|---|---|
| `config.structure` | Read discovered project configuration and parse supported fields for a pinned host version. | Report invalid syntax, field types known to be rejected, or rejected duplicate keys. Leave unknown extension keys and unqualified versions unconfirmed. When a parent configuration cannot be parsed, point dependent rules to the shared cause. Parse it again on recheck. |
| `instruction.entry` | For the selected host and working directory, resolve candidate files, precedence, and the byte budget using discovery rules for a supported version. | Report a missing, shadowed, or truncated entry only if the workspace explicitly requires it. Pass when an equivalent entry exists. An absent entry without a requirement is informational. Resolve the same host and directory again on recheck. |
| `instruction.import` | Parse native imports from applicable instructions and identify the source and literal target. | Report a missing target in readable scope or an import cycle. Leave external approval, dynamic references, or unknown host modes unconfirmed. Recheck the import chain after repair. |
| `skill.manifest` | Check workspace `SKILL.md` files and metadata in the selected host's discovery scope. | Report parse errors and invalid required fields under the host version's constraints. Include load evidence if available. Evaluation verifies triggering in a task. Recheck the same discovery scope and metadata. |
| `skill.reference` | Resolve explicit references from applicable Skills to required local materials, such as a checklist or template required by a task step. | Report a confirmed missing target. Examples, remote links, and task-generated files do not establish absence. Use `workflow.entry` for execution entries. Recheck the same reference and target. |
| `workflow.entry` | Parse actual steps in applicable instructions, Skills, or explicitly referenced workflow docs. First support literal script paths and `npm run` and `pnpm run` with a known package directory. | Report a missing file or package script if the working directory and target are known. Skip documentation examples. Leave dynamic directories and generated targets unconfirmed. Recheck the path from the source step to the resolved entry without running the command. |
| `hook.definition` | Parse the host's hook configuration and check event, matcher, and handler definitions. | Report invalid declarations that can be established on the supported version. Recheck the same configuration layer and event. |
| `hook.target` | For command hooks, resolve local scripts only where the host working directory and relevant arguments are statically known. | Report the command location and resolved path when the script is missing. Leave unknown variables, dynamic commands, or targets awaiting generation unconfirmed. Resolve the path again without firing the hook. |
| `hook.activation` **On demand** | For a task-required or user-selected hook, obtain registration, disablement, or trust evidence via a supported read-only source. | Report the reason when evidence shows the hook is inactive and it affects a known use. A missing event observation does not prove a hook is unregistered. Obtain allowed observations again without granting trust. |
| `permission.task` **On demand** | The selected task specifies a required operation or permission limit, and applicable host rules, scope, and policy provenance are available. | Report the matching source if a known rule blocks a required operation or access exceeds an explicit limit. Show approval separately. Separate configured inference from session observations. Leave unavailable effective policy unconfirmed. Recheck the same operation without changing permissions. |

Start with configuration syntax and discovery scope, then check components and references. Show each underlying issue once and point dependent unconfirmed results to its cause. Provide an applicable diff only when evidence identifies one project-file fix. Otherwise give manual guidance. Default results are for review. The caller selects gate rules by revision and qualified scope.

Use observed failures to qualify Skill ID conflicts, required task tools, and MCP declaration integrity next. Report a Skill ID conflict only within one host discovery scope when the specification or host evidence shows ambiguity. Keep description quality, token scores, and inferred instruction conflicts as review questions.

[Rules](../architecture/2026-12-14-rule-based-improvement.en.md) provides checks, evidence queries and rechecks. Each result records rule revision, applicable host and version, scope, location, evidence, effect, and any minimal fix. Distinguish pass, issue, unconfirmed, and not applicable. State static declarations, host observations, and execution evidence separately. Run rules with reliable criteria by default. Missing optional components are acceptable. Add MCP, subagent, memory, and execution environment rules based on observed failures.

Before adding a rule, require a reproducible issue, a valid counterexample, and a case with insufficient evidence or where the rule does not apply. Rules that provide a fix also cover conflict, application, and recheck within the original scope. Compare host-specific rules with actual host behavior in fixtures on pinned versions. Use sentinel fixtures to verify that default checks execute no repository commands or hooks. First deliver the broken release verification case for `workflow.entry`, then qualify the remaining rules. New experience can propose a rule. Fixtures and review determine whether to ship it.

For example, a declared hook points to a missing script. Rules reports the configuration location. If the evidence identifies a unique repair, Workspace presents the diff and applies it after approval. Rules rechecks the reference with the original rule and scope. Registration and firing require separate evidence. Apply and undo use version checks. Checks do not grant permissions, trust hooks, or change user or organizational settings. Fix and recheck issues with a deterministic answer. Use the controlled trial for changes whose effect on task behavior needs comparison.

### First implementation

On-demand checks can read a user-selected `evidenceFile` within the workspace. Its absolute `project` and `cwd` bind the `hosts` entries for `codex` or `claude-code`. Each host entry has a `version`, optional `hooks` states keyed by hook locator, and optional `permissions` keyed by operation. Permission entries have a `decision` and `source`. An absent or unmatched observation yields an unconfirmed result. Results give static configuration and selected host evidence different provenance.

## Alternatives considered

Per-file format checks can catch parser errors, but instruction-to-package-script, hook-to-local-file, and task-to-permission checks require cross-file references or host evidence. The catalog therefore supports both single-file and cross-file checks and leaves conclusions unconfirmed when evidence is missing.

## Acceptance criteria

First qualify checks without model calls for Codex and Claude Code. Cover missing and equivalent instruction entries, broken references, a declared but unregistered hook, unknown registration, managed policy overriding project permissions, permissions blocking a required task, absent optional components, and an instruction or Skill that points to a missing verification entry. Verify that read-only checks execute no hooks. Recheck a fix with the original conditions and retain unconfirmed states where evidence is missing.

# Decision note: Each Agent plugin interprets its native configuration for static checks

[中文](2026-12-19-agent-static-checks.md) | English

Status: proposed

## Problem

In one workspace, Codex may select one instruction file, DSH may combine several and Claude Code may also resolve imports. The shared parser currently uses switches such as `firstInstruction` and `projectRoots` to control discovery and selection. It also implements DSH Skill precedence. Moving only the file names into plugins still lets assumptions about one product affect another.

For example, DSH skips a Skill with invalid invocation settings. If the shared parser selects that Skill by directory priority first, it reports a usable Skill with the same name in another directory as shadowed.

## Proposal

The later [Diagnosis plugin decision](2026-12-21-diagnosis-plugin.en.md) takes over the verdicts assigned to Rules below. Agents still interpret native configuration and Workspace still supplies facts.

This decision refines [plugin responsibilities](2026-12-13-plugin-responsibilities.en.md) and [package boundaries](2026-12-19-plugin-packages.en.md). **Keep all product-specific logic for static checks in the corresponding `plugins/agents/<product>/` package.** A plugin can provide static checks and execution sessions independently. Static checks require no installed Agent executable, sign-in or model call.

### From native configuration to findings

| Owner | Responsibility |
|---|---|
| Agent plugin | Interpret the project root, configuration layers, instruction chain, Skills, Hooks and permissions for the target product, version and working directory. Return native facts with sources, dependencies, selection reasons, scope and uncertainties. |
| Workspace | Define [assets and dependencies](2026-12-13-harness-assets.en.md) and read-only ports. Enforce authorized scope, provide file access and retain facts and evidence references separately for each target. |
| [Rules](2026-12-14-rule-based-improvement.en.md) | Compare facts with task requirements. Report a pass, an issue, an unconfirmed result or an inapplicable check. Supply reasons, suggested repairs and recheck results. |

Workspace gives the target Agent plugin a view of authorized files. Through `StaticAgentAdapter`, the plugin determines which files to inspect, how to parse them, which declarations are valid and which take precedence, returning structured shadowing, omission, truncation, invocation and override facts directly so Workspace does not infer them again. Rules consumes only the facts that Workspace exposes. Products can share utilities in `@wombat/agent-support` for path checks, byte counts and safe JSON, TOML and YAML parsing. Shared utilities must not select product defaults, interpret native fields or emulate a product’s loading rules through switches. Remove product branches from shared code and retire the old parsing paths.

Static checks read data only. Never run commands, Hooks, patch expressions or workspace plugins. Report uncertainty when discovery would exceed the authorized scope, a required file is unreadable or a version difference affects the conclusion. For the default DSH profile, if no `.git` marker exists within the authorized workspace and the authorized root does not reach the filesystem root, use the working directory for local discovery while marking the outer root boundary unconfirmed with an explicit gap. Distinguish declarations, expected behavior and observed loads. Only trusted runtime evidence for the same scope can confirm loading, activation or effective permissions. Never substitute another Agent’s parser for a missing capability.

### Behavior by product

| Independent package | Examples of native behavior |
|---|---|
| `@wombat/agent-codex` | Instruction overrides, fallback files, byte budgets, configuration and Hook declarations. |
| `@wombat/agent-claude-code` | Instruction imports and cycles, precedence of project and local settings, Hook and permission declarations. |
| `@wombat/agent-dsh` | Project roots, instruction chains, configuration and Bundle patches, Skill discovery and invocation limits. Distinguish profile declarations from runtime state. |

Validate Skill manifests before resolving duplicate names among valid candidates. Distinguish model invocation from user invocation. A top-level Markdown file can be a flat Skill or directory guidance. Explain why DSH ignores a file. This alone does not justify rewriting guidance as a Skill. The [same plugin’s session capability](2026-12-19-dsh-execution.en.md) supplies actual execution evidence.

## Alternatives considered

Central parsing lets products share traversal code, but each new precedence rule adds a shared branch. Putting product decisions in Rules would make discovery and inspection interpret the same configuration separately. Independent adapters require native fixtures for each plugin and keep changes local to the product.

## Acceptance criteria

1. Check the same directory with Codex, Claude Code and DSH. Verify overrides, imports and merging for each product. A change to one product’s native rules requires edits only to that plugin and its tests. Update its behavior revision. Other products retain their results and binding fingerprints.
2. With the default DSH profile, locate the nearest `.git` root from the working directory. Use the working directory if no marker exists. Exclude outer instructions and Skills in nested repositories. Within each candidate group in a directory, deduplicate trimmed content and retain equivalent sources. Apply the default 65,536-byte budget to the rendered instruction chain. Report omissions or truncation for both single-file and combined overflow.
3. Verify DSH directory and flat Skills and the precedence of duplicate names in `.dsh/skills` and `.agents/skills`. Reject invalid `user-invocable` and `disable-model-invocation` values and unsupported legacy keys. Invalid candidates must not shadow valid ones.
4. Test uncertainty with dynamic patches, Hooks without registration evidence and unverifiable permissions. Static checks must still work without a session provider. Checks and rechecks must never execute workspace code, start trials or write to the assets under inspection.

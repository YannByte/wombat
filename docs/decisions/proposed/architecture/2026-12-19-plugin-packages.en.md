# Decision note: One source package per plugin

[中文](2026-12-19-plugin-packages.md) | English

Status: proposed

## Problem

Codex, Claude Code and DSH register separate Cordis components but share the dependencies, build entry and test command of `@wombat/agents`. Relative imports within a package can bypass checks between packages. When we add execution support to DSH, it is hard to verify in isolation that DSH does not depend on the Codex implementation. Deterministic checks, content grading and blind review share `@wombat/evaluators` and have the same problem.

## Proposal

This decision replaces only the provision in [Plugin responsibilities](2026-12-13-plugin-responsibilities.en.md) that lets multiple plugins share a source package. Responsibilities, port ownership, composition by operation and [Cordis lifetimes](2026-12-13-cordis-host-plugins.en.md) stay unchanged.

### Package boundaries

Give each core plugin and each independently replaceable capability implementation a private pnpm workspace package. The package owns dependencies, public exports, compilation and tests. Cordis components handle registration, injection and disposal. One plugin can register multiple components. For example, the Evaluation package can activate its query and execution components separately. Propose, Probe and Compose are steps inside Harness².

Before adding a plugin, identify its consumer, minimum port, replacement procedure and the operations that remain available after removal. Keep helpers that change with one implementation inside its package. Extract an internal library when multiple implementations need the same general code, such as `@wombat/agent-support` under `packages/agent-support/` for product-agnostic safe parsing, byte counts, launcher digests, process tree cleanup and explicit task source readers. Libraries must not depend on Cordis, import concrete plugins, list plugins or manage their lifetimes.

### Target directories and package names

Paths are relative to `plugins/`. Match the names in braces one by one. For example, `agents/dsh/` maps to `@wombat/agent-dsh`.

| Directory | Workspace package |
|---|---|
| `{workspace,evaluation,improvement,storage}/` | `@wombat/{workspace,evaluation,improvement,storage}` |
| `agents/{codex,claude-code,dsh,antigravity}/` | `@wombat/agent-{codex,claude-code,dsh,antigravity}` |
| `environments/local/` | `@wombat/environment-local` |
| `evaluators/standard/` | `@wombat/evaluator-standard` |
| `solvers/native/` | `@wombat/solver-native` |
| `scorers/{deterministic,content,blind}/` | `@wombat/scorer-{deterministic,content,blind}` |
| `improvers/{harness2,rules}/` | `@wombat/improver-{harness2,rules}` |

The category directories contain only subdirectories. Keep package manifests, aggregate exports and registration entries out of them. Place `AGENTS.md` at most one directory deep (such as `plugins/AGENTS.md`), not inside every core plugin, category directory or plugin package. Each plugin has its own `package.json`, `tsconfig.json`, `src/index.ts`, `src/plugin.ts` and `tests/`. Export contracts and registration components through the public entry. Build and ship the plugins with the CLI. The root manifest owns the release version.

### Dependencies and composition

Runtime defines Session and call lifetimes. Workspace owns the asset fact and task source ports. Evaluation defines the [Evaluator, Solver and Scorer ports](2026-12-19-evaluation-methods.en.md). An internal component manages [each trial](2026-12-19-evaluation-trial-lifecycle.en.md). Improvement defines the Improver port. Implementations depend only on the public contracts they need. Core plugins retain their [dependency direction](2026-12-13-core-plugins.en.md). Implementations in the same category must not import each other. Plugins must not access another plugin’s private paths or storage.

Only the trusted CLI composition root knows all built-in plugins. It selects implementations for each operation. Runtime injects them through Cordis. For example, when DSH executes a task and Codex proposes changes, the trial runner in Evaluation receives the [execution environment](2026-12-19-execution-environment.en.md) and gives the bound DSH session to the Native Solver. Improvement receives only the read-only Codex proposal session. Neither adapter needs to know about the other. Package names and directories do not affect run identity. Binding checks still use the selected plugins, behavior revisions and effective settings.

## Alternatives considered

- A package per category needs fewer manifests, but its dependencies cannot restrict imports between implementations in the same category. Separate packages require more workspace configuration and test entries. They let us check each dependency boundary independently.
- A package per Cordis component would separate read and write services in the same domain. Components in one package can still start and stop independently for each operation.

## Acceptance criteria

1. pnpm workspace discovery, builds, tests and module checks identify all plugins by their manifests. Each package can compile, check types and run tests with its declared dependencies. Remove the old category packages and any entries that re-export plugins under previous package names.
2. Use negative fixtures to reject DSH imports of Codex, imports of private plugin paths and Runtime imports of concrete plugins. Allow implementations to import public ports from consumers.
3. Remove an Agent from composition. Verify that other Agents and historical queries still work. Remove model review plugins and verify that deterministic checks still work. If a required implementation is missing, stop before side effects. Never switch implementations silently.
4. Start the query component of a plugin on its own. Verify that replacing an unselected implementation leaves the run fingerprint unchanged. Build the CLI and verify that commands, public identifiers and workspace asset paths stay unchanged.

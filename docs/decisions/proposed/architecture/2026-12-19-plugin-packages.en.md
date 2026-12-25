# Decision note: Plugin packages and component boundaries

[中文](2026-12-19-plugin-packages.md) | English

Status: proposed

The [package ownership decision](../../implemented/architecture/2026-12-22-package-ownership.en.md) specifies the host and Runtime boundaries.

## Problem

Agent adapters once shared dependencies and build entries. Relative imports bypassed package checks, making it hard to verify DSH and Codex dependencies in isolation. Giving each independently activated component a package increases build and composition costs.

## Proposal

Keep the [plugin responsibilities](2026-12-13-plugin-responsibilities.en.md) and [Cordis lifetimes](2026-12-13-cordis-host-plugins.en.md). The [evaluation boundaries decision](2026-12-19-evaluation-boundaries.en.md) replaces the separate packages for the Solver and each built-in scoring capability. Each Agent product retains a separate package.

### Package boundaries

An interface limits what a caller can do. A Cordis component defines injection, activation and disposal. A plugin package owns an independently evolving responsibility, dependencies, exports, build and tests. Give each core plugin a package. Apply the [split criteria](2026-12-13-plugin-responsibilities.en.md) to capabilities. One package can register several components, such as queries and execution in Evaluation. Propose, Probe and Compose remain steps inside Harness².

Before adding a plugin, identify its consumer, minimum port, replacement procedure and the operations that remain available after removal. Keep helpers that change with one implementation inside its package. Extract an internal library when multiple implementations need the same general code, such as `@wombat/agent-support` under `packages/agent-support/` for product-agnostic safe parsing, byte counts, launcher digests, process tree cleanup and explicit task source readers. Libraries must not depend on Cordis, import concrete plugins, list plugins or manage their lifetimes.

### Prefer existing tools and libraries

For general capabilities, check the standard library and existing repository code first. Then compare maintained libraries or local tools. Use the same representative samples to check accuracy, errors and resource limits. Compare licenses, target platforms, dependency size, offline use and isolation. Reuse a suitable implementation. Before writing a custom one, explain the specific gap, test evidence and proposed scope in the change review. Implement only the missing part. Wombat retains control of permissions, domain decisions, evidence and recovery.

When adding, changing or reviewing code, check existing implementations in scope. Compare inputs, outputs and failure behavior to find duplicate logic across different names and implementations. Replace custom code when a proven tool meets the requirements. Remove the old path. Give each business rule one owner. All entry points use its public interface. Keep host differences in adapters. Merge implementations only when their input and behavior constraints match.

Separate production dependencies from verification tools. Production code uses the selected implementation directly. Property tests check results against independent expectations. If a check must run before dependency installation and needs a separate implementation, document the constraint. Check both implementations against the same valid inputs and counterexamples.

Keep dependencies in the package that uses them. Pin distributed dependencies and update license notices. The [execution environment](2026-12-19-execution-environment.en.md) discovers, verifies and isolates local tools for trials and reviews. Record actual tool identities in bindings. Do not install tools implicitly, convert files online or expand read access. A library, command or file format alone does not justify a plugin.

For example, the macOS review flow can use `pdftotext` with permission to extract text from PDF inputs. Supplying a PDF does not make a tool mandatory or imply support for all deliverables. For Office and other formats, prefer existing parsers. Supply only authorized content and link each extracted view to the original. Record verified page, sheet or cell locations where available. Mark truncation and gaps. Parsers cannot decide acceptance. Block execution at preflight when a required tool is missing. If optional conversion fails, preserve the original, report the evidence gap and leave dependent conclusions unconfirmed.

### Target directories and package names

Paths are relative to `plugins/`. Match the names in braces one by one. For example, `agents/dsh/` maps to `@wombat/agent-dsh`.

| Directory | Workspace package |
|---|---|
| `{workspace,diagnosis,evaluation,improvement,storage}/` | `@wombat/{workspace,diagnosis,evaluation,improvement,storage}` |
| [Maintenance plugin](2026-12-22-maintenance-plugin.en.md) `maintenance/` | `@wombat/maintenance` |
| `interfaces/cli/` | `@wombat/interface-cli` |
| `agents/{codex,claude-code,dsh,antigravity}/` | `@wombat/agent-{codex,claude-code,dsh,antigravity}` |
| `environments/local/` | `@wombat/environment-local` |
| `evaluators/standard/` | `@wombat/evaluator-standard` |
| `scorers/standard/` | `@wombat/scorer-standard` |
| `improvers/{harness2,rules}/` | `@wombat/improver-{harness2,rules}` |

The category directories contain only subdirectories. Keep package manifests, aggregate exports and registration entries out of them. Place `AGENTS.md` at most one directory deep (such as `plugins/AGENTS.md`), not inside every core plugin, category directory or plugin package. Each plugin has its own `package.json`, `tsconfig.json`, `src/index.ts`, `src/plugin.ts` and `tests/`. Export contracts and registration components through the public entry. Build and ship the plugins with the CLI. The root manifest owns the release version.

### Dependencies and composition

Runtime defines Session and call lifetimes. Workspace owns the asset fact and task source ports. Evaluation defines the [Evaluator and Scorer ports](2026-12-19-evaluation-methods.en.md). An internal component manages [each trial](2026-12-19-evaluation-trial-lifecycle.en.md). Improvement defines the Improver port. Implementations depend only on the public contracts they need. The [Diagnosis plugin](2026-12-21-diagnosis-plugin.en.md) extends the [core dependencies](2026-12-13-core-plugins.en.md). Implementations in the same category must not import each other. Plugins must not access another plugin’s private paths or storage.

Under the [CLI plugin decision](../../implemented/architecture/2026-12-22-cli-plugin.en.md), only the application host knows all built-in plugins. It selects implementations for each operation. Runtime injects them through Cordis. For example, when DSH executes a task and Codex proposes changes, the trial runner in Evaluation receives the [execution environment](2026-12-19-execution-environment.en.md) and submits the task through the bound DSH session. Improvement receives only the read-only Codex proposal session. Neither adapter needs to know about the other. Package names and directories do not affect run identity. Binding checks still use the selected plugins, behavior revisions and effective settings.

## Alternatives considered

- A package per category needs fewer manifests, but its dependencies cannot restrict imports between implementations in the same category. Separate packages require more workspace configuration and test entries. They let us check each dependency boundary independently.
- A package per Cordis component would separate read and write services in the same domain. Components in one package can still start and stop independently for each operation.
- A custom parser allows precise control but requires continuing work on format variants, damaged files and resource use. Reusing an established implementation still requires checks on dependencies, authorization and output quality.

## Acceptance criteria

1. pnpm workspace discovery, builds, tests and module checks identify all plugins by their manifests. Each package can compile, check types and run tests with its declared dependencies. Remove the old category packages and any entries that re-export plugins under previous package names.
2. Use negative fixtures to reject DSH imports of Codex, imports of private plugin paths and Runtime imports of concrete plugins. Allow implementations to import public ports from consumers.
3. Remove an Agent from composition. Verify that other Agents and historical queries still work. Remove model review components and verify that deterministic checks still work. If a required implementation is missing, stop before side effects. Never switch implementations silently.
4. Start the query component of a plugin on its own. Verify that replacing an unselected implementation leaves the run fingerprint unchanged. Build the CLI and verify that commands, public identifiers and workspace asset paths stay unchanged.
5. Verify conversion and links to original evidence with an authorized PDF input. Check tool invocation, cleanup and evidence gaps for missing permission, missing tools, corrupt data, exceeded limits and cancellation. Repeat for new formats and check their specific locations and content. Verify pinned versions and licenses of distributed dependencies.
6. Check that affected callers use the same business rule. Verify removal of obsolete implementations and unused dependencies. Compare normal, ambiguous, failed and over-limit results on the same inputs. For retained custom logic, verify the specific gap and regression tests. When distribution changes, verify the entry point in a clean installation.

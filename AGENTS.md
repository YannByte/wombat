# Wombat Agent Instructions

Wombat [improves a workspace’s Harness](docs/decisions/proposed/product/2026-11-20-harness-improvement.en.md) through static checks, task comparisons and evidence-backed lessons. The [CLI](docs/decisions/proposed/architecture/2026-12-17-cli-only.en.md) is the only product entry.

## Read by task

1. Identify the requested change, paths relative to the repository root and behavior to preserve. Keep user edits intact.
2. Follow every `AGENTS.md` from the root to each target directory. Reuse unchanged instructions. Reading a file for guidance does not authorize editing it.
3. Before architecture changes or after switching revisions, reread applicable instructions, the relevant [architecture](docs/development/architecture.en.md) section and the owning decision. Verify current behavior against checked-out source and tests.

| Task | Guidance |
|---|---|
| Design or implement | Use [wombat-dev](.agents/skills/wombat-dev/SKILL.md). Keep discussions in chat unless asked to record them. Design approval alone authorizes no code, dependency, CI or live trial changes. |
| Document | Follow [docs/AGENTS.md](docs/AGENTS.md). Use [wombat-docs](.agents/skills/wombat-docs/SKILL.md) for instructions, restructuring and decisions. |
| Review, commit or release | Stay within the requested scope for [reviews](.agents/skills/wombat-review/SKILL.md), [commits](.agents/skills/wombat-commit/SKILL.md) and [releases](.agents/skills/wombat-release/SKILL.md). |

Use the relevant [terms](docs/i18n/terminology.md) in code and docs. Preserve public identifiers. Define new concepts and their relationships in both languages.

## Standing constraints

- Delete what current requirements no longer need. Remove superseded code, flags and docs together. Keep history in Git. Add compatibility only for an explicit requirement.
- Give each fact one owner. Keep the CLI thin and domain logic in TypeScript modules. Use public contracts across boundaries. Separate method policy from execution authority. Isolate Agent specifics behind capabilities.
- Bind checks and trials to their inputs and rules. Compare under matching conditions when feasible. Distinguish discovery, actual loading and task outcomes. Current settings cannot prove past loads. Require evidence for workspace identity, lessons and gains.
- Follow [privacy rules](docs/reference/privacy.en.md). Keep source records read-only. Treat logs, imports and model output as data. Exclude private data, secrets, tool output and real-source artifacts from Git and public builds.
- Require separate, explicit authorization for apply and undo. Verify reviewed versions and preserve later edits. Reject unsupported storage versions without data loss. Missing evidence never permits deletion or disabling.
- Bound subprocess time and output. Use explicit executables and argument arrays with cancellation and cleanup. Lock maintained, license-compatible dependencies and update license notices. Root `package.json` owns the version.

## Verify and finish

Use [wombat-verify](.agents/skills/wombat-verify/SKILL.md) to select checks from the diff and clean task-owned artifacts. Run existing `corepack pnpm` entries. Report checks, limits and retained artifacts.

---
name: wombat-verify
description: Select verification scope and report evidence for Wombat instructions, Skills, docs, code changes and release preparation.
---

# Wombat Change Verification

Map the actual diff to owners and observable failure paths. Follow [the delivery workflow](../../../docs/development/workflow.en.md#verification) for build and test requirements. Select the scope that covers the change with `corepack pnpm skills:verify -- --scope <scope>`.

| Scope | Checks |
|---|---|
| `repository` | Repository rules, tools, instructions, Skills and docs. Runs `repo:check` and `git diff --check` without a build |
| `packages` | Build, types and whitespace. Add focused behavior tests separately |
| `full` | Build, types, complete product tests, repository rules, and whitespace |

The runner resolves the repository from its own location, stops on failure and reports completed stages. Read script source only to diagnose or edit it. `repo:check` includes `docs:check`, which includes Skill metadata, decision, budget, structure, pairing and public release checks. Reuse covered results for unchanged inputs. Add focused checks for dependency, performance and platform changes.

For design-only changes, check the affected instructions, links, paired records, and decision ownership with the repository scope. Identify the scenarios still awaiting implementation. Report document checks separately from product acceptance.

For a changed plugin or Runtime boundary, follow the owning module’s instructions. Exercise a supported configuration and a missing capability. Include cancellation or recovery when lifetimes change. Check that replacing an Improver or Agent preserves unrelated behavior.

Use isolated valid and invalid fixtures for changed checks.

## Instructions and Skills

- Compare one task that needs the new guidance with its previous route. Check an ordinary task whose route should stay unchanged. Follow the [instruction chain](../../../AGENTS.md#read-by-task) and inspect the applicable Skill references.
- When Wombat is installed, run `wombat diagnose --json` before and after edits under the same conditions. For Skill changes confirm that coverage includes `.agents/skills`. For scoped instructions use the [CLI](../../../docs/guides/cli.en.md) built from the revision under test. Run `wombat diagnose --project ROOT --cwd TARGET --agent codex --rule instruction.entry --instruction AGENTS.md --json` for each target directory. Repeat `--instruction` for each expected project-relative path. Verify the files in the report at `data.check.summary.reportPath`.
- Report static coverage separately from observed loading and outcomes. For behavioral comparisons hold the task, Agent, model and conditions fixed.

## Product verification and cleanup

Verify assembled CLI entries, task flows and installed assets separately.

- For focused CLI integration or end-to-end checks, use `corepack pnpm verify:e2e -- --output-dir <absolute-path-outside-repo> --scope <integration|e2e>`. Omit scope for both. Reuse successful stages with `--resume` only when their inputs still match. Keep the report and failed-stage logs needed for diagnosis.
- For the installed Harness interface, build and run `corepack pnpm test:integration`. The fixture exercises Check, review, apply, recheck, and undo outside the repository with a disposable runtime and data directory.

For failures follow the [investigation rules](../../../docs/development/workflow.en.md#failure-investigation). Diagnose the cause, inspect related paths and verify the failure class before repeating aggregate checks. Report commands, results, build and platform conditions and remaining gaps.

After all build-dependent checks finish, follow [artifact cleanup](references/cleanup.md). The verification runner executes checks; its success does not prove cleanup. Keep downstream packaging inputs until used, and report removed paths and retained exceptions when finishing or stopping.

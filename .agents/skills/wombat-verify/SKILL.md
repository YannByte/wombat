---
name: wombat-verify
description: Select verification scope and report evidence for Wombat cross-module changes, regressions, and release preparation; use when test and acceptance coverage needs judgment.
---

# Wombat Change Verification

Map the actual diff to owners and observable failure paths. [Root completion requirements](../../../AGENTS.md) remain authoritative.

Use `corepack pnpm skills:verify -- --scope <scope>` as the primary runner:

| Scope | Checks |
|---|---|
| `repository` | Source repository rules and whitespace; no build prerequisite |
| `packages` | Build, types, and whitespace; add relevant focused behavior tests separately |
| `full` | Build, types, complete product tests, repository rules, and whitespace |

The runner stops on the first failure and reports completed stages. It resolves its repository from its own location rather than the caller's directory. Do not reload script source for ordinary execution. Dependency, performance, and platform-specific work still needs the focused checks in the owning workflow; these scopes do not replace them.

For design-only changes, check the affected instructions, links, paired records, and decision ownership with the repository scope. Identify the scenarios still awaiting implementation. Report document checks separately from product acceptance.

For an implemented loop or Agent change, use the [architecture guide](../../../docs/development/architecture.en.md) to find the relevant decision. Exercise the changed boundary with a supported configuration and a missing capability. Include cancellation or recovery when lifetimes change. Check that replacing a strategy or Agent preserves unrelated behavior.

Use isolated valid and invalid fixtures for changed checks. Verify assembled CLI entries, task flows, and installed assets separately.

- For a change to this workspace's instructions or Skills, select a task that exercises the changed guidance and an ordinary task whose behavior must be preserved. Compare the same task and conditions when testing agent behavior. Report source checks and observed session behavior independently.
- For focused CLI integration or end-to-end checks, use `corepack pnpm verify:e2e -- --output-dir <absolute-path-outside-repo> --scope <integration|e2e>`. Omit scope for both. Reuse successful stages with `--resume` only when their inputs still match. Keep the report and failed-stage logs needed for diagnosis.
- For the installed Harness interface, build and run `corepack pnpm test:integration`. The fixture exercises Check, review, apply, recheck, and undo outside the repository with a disposable runtime and data directory.

Do not repeat unaffected passing checks. Follow the [failure investigation rules](../../../docs/development/workflow.en.md#failure-investigation): establish the root cause, inspect every matching entry, batch repairs, and verify the failure class before aggregate or platform retries; report commands actually run, results, build/corpus/platform conditions, and remaining gaps. A successful script does not establish a complete product journey.

After all build-dependent checks finish, apply [artifact cleanup](references/cleanup.md). The verification runner executes checks; its success does not prove cleanup. Keep downstream packaging inputs until used, and report removed paths and retained exceptions when finishing or stopping.

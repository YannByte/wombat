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
| `client` | Build, types, and whitespace; add relevant focused behavior tests separately |
| `full` | Build, types, complete product tests, repository rules, and whitespace |

The runner stops on the first failure and reports completed stages. It resolves its repository from its own location rather than the caller's directory. Do not reload script source for ordinary execution. Rust-only, dependency, performance, and platform-specific work still needs the focused checks in the owning workflow; these scopes do not replace them.

Use isolated valid and invalid fixtures for changed checks. Verify assembled CLI entries, task flows, and installed assets separately.

- For a change to this workspace's instructions or Skills, select a task that exercises the changed guidance and an ordinary task whose behavior must be preserved. Compare the same task and conditions when testing agent behavior. Report source checks and observed session behavior independently.
- For focused CLI/core integration or end-to-end checks, use `corepack pnpm verify:e2e -- --output-dir <absolute-path-outside-repo> --scope <integration|e2e>`. Omit scope for both. Reuse successful stages with `--resume` only when their inputs still match. Keep the report and failed-stage logs needed for diagnosis.
- For the product Harness runner, use `corepack pnpm verify:harness-trial -- --codex-bin <absolute-path>` for the synthetic host check. Use `corepack pnpm verify:harness-installed -- --release <directory> --output-dir <absolute-path-outside-repo> --codex-bin <absolute-path>` for installed trial acceptance on macOS arm64. Use a disposable installation and keep user data and registrations outside the fixture.

Do not repeat unaffected passing checks. Follow the [failure investigation rules](../../../docs/development/workflow.en.md#failure-investigation): establish the root cause, inspect every matching entry, batch repairs, and verify the failure class before aggregate or platform retries; report commands actually run, results, build/corpus/platform conditions, and remaining gaps. A successful script does not establish a complete product journey.

After all build-dependent checks finish, apply [artifact cleanup](references/cleanup.md). The verification runner executes checks; its success does not prove cleanup. Keep downstream packaging inputs until used, and report removed paths and retained exceptions when finishing or stopping.

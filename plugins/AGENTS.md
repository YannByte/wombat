# Plugin instructions

Follow [responsibilities](../docs/decisions/proposed/architecture/2026-12-13-plugin-responsibilities.en.md), [package](../docs/decisions/proposed/architecture/2026-12-19-plugin-packages.en.md) and [service](../docs/decisions/proposed/architecture/2026-12-13-core-plugins.en.md) decisions.

## Shared boundaries

- One package per core plugin. Split a capability only for a distinct responsibility with a replacement or dependency boundary, independent evolution and safe removal. Name consumers, minimum ports and surviving operations. No manifests or exports in category directories.
- Use public ports. Never import another plugin’s implementation or read its storage. Separate access with narrow interfaces and lifetimes with Cordis components.
- The application host selects plugins. Cordis manages them through `defineComponent`, `inject` and `ctx.provide` in `src/plugin.ts`. Keep domain code Cordis-free. Never add a second registry, resolver or global lookup.
- Bind only required capabilities. Keep reads model-free and trial-free. Fail before side effects on missing dependencies. Never silently switch Agent or model. Test removal, replacement, cancellation and recovery. Revise only affected fingerprints.

## Core plugins

- **[Workspace](workspace/README.md)** owns [assets](../docs/decisions/proposed/architecture/2026-12-13-harness-assets.en.md), Tasks, Cases, Suites, Fixtures, Lessons, revisions and receipts. Keep source sessions read-only. Get discovery rules from Agents. Give Diagnosis and Evaluation versioned facts and origins without verdicts. Distinguish declarations from loads. Verify scope, revisions, dependencies and fingerprints under the write lock. Test stale evidence, replay and undo after later edits.
- **[Storage](../docs/decisions/proposed/architecture/2026-12-13-workspace-storage.en.md)** provides one record port per owner. Keep the DB outside the project. Verify identity, paths, permissions and version. Read current assets from live files and past inputs from frozen snapshots. Keep locks, leases and transactions internal. Test rollback, stale writes, isolation, links and unsupported versions.
- **[Diagnosis](../docs/decisions/proposed/architecture/2026-12-21-diagnosis-plugin.en.md)** owns checks, findings, rechecks and diagnosis runs. Keep static reads independent of history and models. Preserve evidence and unknowns. Verify scope before reading, transmitting or reusing history.
- **[Evaluation](../docs/decisions/proposed/architecture/2026-12-13-evaluation-model.en.md)** freezes authorized designs, inputs, criteria, versions, repetitions and bindings. Only the [trial runner](../docs/decisions/proposed/architecture/2026-12-19-evaluation-boundaries.en.md) opens writable sessions and submits each unchanged task once. Own isolation, cancellation, sealing and cleanup. Check interaction revisions, static evidence, coverage, regressions and deltas against samples. Preserve Trial identity on retry. Reassess without execution.
- **[Improvement](../docs/decisions/proposed/architecture/2026-12-14-improvement-contract.en.md)** owns Exploration, Attempt and optional Selection. Bind one Improver for policy, options and cursors. Grant bounded operations and evidence references. Keep reads independent. Separate proposals from execution. Reserve budget before dispatch, settle each child once and resume from committed references. Verify eligibility and ownership. Seal selections before scoring or reflection. Keep delivery read-only.

## Capability owners

- **[CLI](interfaces/cli/README.md)** owns arguments, local help, streams, [copy](../docs/i18n/product.en.md) and exits. Send progress to stderr. Use only injected operations.
- **[Maintenance](../docs/decisions/proposed/architecture/2026-12-22-maintenance-plugin.en.md)** separates installation checks, release queries and explicit updates. Never accept installation paths or release sources from the frontend.

- **[Agents](../docs/decisions/proposed/architecture/2026-12-13-cordis-host-plugins.en.md)** own product-specific models, versions, Harness, TaskSource, [native checks](../docs/decisions/proposed/architecture/2026-12-19-agent-static-checks.en.md) and sessions. One plugin per product. Callers assign roles. Use Runtime sessions and SessionEnvironment. Enforce native precedence, limits and permissions. Never import Evaluation. Test drift, gaps and malformed events.
- **[Environments](../docs/decisions/proposed/architecture/2026-12-19-execution-environment.en.md)** separate preflight from preparation. Keep executable paths and live capabilities out of plans. Own discovery, overrides, probes, trial directories and delegated commands. Verify grants before dispatch. Reject unsafe paths and writes. Isolate offline tools from credentials and review conversion. Test confinement.
- **Evaluators** propose defaults, allowed variables, sampling, pairing, scoring and review policy through Evaluation. Reduce repetitions per Case first. No dispatch, sessions, storage or budget changes. Test failures and missing pairs.
- **Scorers** bind model-free checks, content grading and blind comparison separately in `standard/`. Cite authorized evidence against frozen criteria. Never dispatch trials or select deliveries. Test invalid replies, recovery and anonymity loss.

## Improvers

Use only the Improver context. Keep method policy out of the core.

**[Rules](../docs/decisions/proposed/architecture/2026-12-14-rule-based-improvement.en.md)** selects unique repairs and requests candidate rechecks through Improvement. No commands, Hooks, models or Evaluation. Static passes cannot prove gains.

**[Harness²](../docs/decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md)** owns directions, batches, checkpoints, prompts and reply checks. Schedule from immutable history and budget. Leave probes ungraded by default. Give roles authorized indexes and read originals on demand. Recheck scope, fingerprints and eligibility before reuse. Never count past sessions or samples twice.

| Mode | Stop condition |
|---|---|
| Suggest | One proposal direction. Mark revisions unverified. No Trial or Selection. |
| Quick | Compare one candidate with a matching baseline. Report checks and gaps. Leave ungraded quality unconfirmed. No composition or Selection. |
| Full | Probe both directions. Test each composition independently. Select only registered composition outputs or explain why none qualify. |

Test budget shortfalls, baseline retention, duplicate submissions, inconclusive results and interrupted selection. Never downgrade silently or apply changes automatically.

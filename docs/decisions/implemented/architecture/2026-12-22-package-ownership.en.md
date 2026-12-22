# Decision Note: ownership across the host, Runtime and plugins

[中文](2026-12-22-package-ownership.md) | English

Status: implemented

## Problem

The CLI owned commands and copy, but the host still interpreted flags. Runtime selected consumers by business role. A central package described commands, records and presentation. Adding an interface or changing a record affected unrelated modules.

## Decision

### Five principles

1. **The host selects and assembles plugins.** It selects trusted implementations by operation, collects Agent capabilities and supplies role bindings and limits.
2. **Runtime runs plugins safely.** It verifies bindings, isolates sessions, enforces limits and manages cancellation and cleanup.
3. **Plugins own their business logic, contracts and policies.** The owner defines inputs, results, record validation, evidence and retry rules.
4. **Each interface owns its copy and interactions.** The CLI owns flags, help, translations and executable next steps. Other interfaces can present the same facts differently.
5. **Share only code that multiple implementations need.** Prefer existing tools and libraries. Keep helpers with a single consumer in that plugin. Agent support shares safe parsing, record reading and process tools.

### Ownership and dependencies

Keep the dependency direction in the [plugin package decision](../../proposed/architecture/2026-12-19-plugin-packages.en.md).

This decision replaces the host path and shared locale location in the [CLI decision](2026-12-22-cli-plugin.en.md) and the separate protocol package in the [Runtime decision](../../proposed/architecture/2026-12-13-cordis-host-plugins.en.md). Keep independent interfaces, read-only isolation and effective binding fingerprints. Interfaces convert syntax to structured requests. Plugins own operation and record contracts. Build tools generate unions and validators from these definitions. The CLI owns help, installation diagnostic output and translation. Common errors and run types can load independently of Cordis.

Keep isolation by owner in the [storage decision](../../proposed/architecture/2026-12-13-workspace-storage.en.md). Runtime uses only common interfaces. Storage implements transactions, files and leases. Business plugins decide when to persist controls, receipts and run state. They define visible evidence, prompts and retry rules.

## Alternatives considered

Combining the host with Runtime would make plugins depend on the host that selects them. A separate protocol package requires two places to maintain each feature. Generating contracts by owner requires build tools to handle references across modules, but requires no extra plugin category.

## Consequences and verification

New interfaces can use the same request API. After contract changes, run `corepack pnpm contracts:generate` and `corepack pnpm contracts:check`. Module checks enforce dependency direction. Host tests cover interface replacement, missing capabilities and cancellation. End-to-end tests cover commands, authorization, recovery and record validation.

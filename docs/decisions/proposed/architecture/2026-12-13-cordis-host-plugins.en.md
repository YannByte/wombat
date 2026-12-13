# Decision note: Compose improvement strategies and host plugins with Cordis Core

[中文](2026-12-13-cordis-host-plugins.md) | English

Status: proposed

## Problem

The [improvement loop](2026-12-13-harness-improvement-loop.en.md) supports interchangeable exploration strategies. If each entry point selects hosts, connects services, and releases resources separately, each new host requires changes in several callers. Parallel trials can also share state that must remain isolated. Adding dependency resolution and cleanup to a custom registry would make Wombat responsible for maintaining a plugin framework.

## Proposal

Use the upstream `cordis` core package. This supersedes the initial exclusion of Cordis from the improvement loop and retains explicit composition of built-in plugins. The change affects only service composition in the [application architecture](2026-12-09-harness-rsi-application-architecture.en.md). The [domain Agent runtime](2026-12-12-wombat-agent-runtime.en.md) retains sessions, user authorization, and action gates. The loop and domain rules remain independent of the framework. See the [decision references](../../REFERENCES.md).

### Three framework responsibilities

| Capability | Design constraint |
|---|---|
| Plugin registration | The Engine composition entry explicitly registers trusted built-in plugins. The plan selects orchestration, proposal, execution, evaluation, and host capabilities. Report missing requirements, duplicate providers for a unique service, or dependency cycles before trials. |
| Dependency injection | Bind services to typed ports at the composition boundary. Give the core and domains only the capabilities they need. Strategies cannot import another plugin's implementation directly. Configuration can select only registered implementations. |
| Lifecycle management | Each top-level request owns a scope. Nested actions reuse services within the request. Parallel trials isolate mutable state. On initialization failure, completion, cancellation, pause, or exception, stop dispatch, wait for pending operations to settle, and release resources in dependency order. |

Use Cordis APIs only in composition and plugin registration. Keep `protocol/`, the CLI, domain models, native host protocols, and persistent records independent of Cordis. The first version excludes dynamic loading, hot reload, a third-party marketplace, and a resident service. In-process plugins share process permissions. Workspace materials cannot specify code to load.

### Hosts are plugins

Each host plugin provides the ports it supports for static interpretation, native discovery, Skill verification, task execution, or review. Resolve the target host first. Check the capabilities required by the operation. Static checks need no executor model. If a capability is missing, block only dependent operations, report the gap, and prevent silent host or model substitution.

For example, a DSH plugin with only static checks can interpret workspace configuration. A trial request must report the missing capability. With an execution-capable plugin, the same proposal, execution, evaluation, and selection rules apply. Inject experiment adapters only in the experiment scope. They cannot change bindings for concurrent CLI requests.

The repository's `plugin/` ships the main user Skill. It conveys intent and authorization and presents results. The Engine composes internal host plugins. Maintain and verify the two separately.

### State and authority

Follow the [improvement loop](2026-12-13-harness-improvement-loop.en.md) for history, budgets, and selection. The orchestration plugin can only suggest the next batch. The core checks scope and budget. Domains validate eligibility and evidence. Registering a service grants no authority to execute, grade, or write.

Before the request ends, persist the plan, plugin IDs and versions, effective configuration fingerprint, host binding, spent budget, and evidence references. Rebuild the scope and verify these records on resume. If the configuration or host changes, retain the previous records and create a new plan. Never serialize framework contexts, service instances, or process handles.

## Alternatives considered

Manual TypeScript composition fits fixed dependencies, but multiple entry points need consistent dependency management and cleanup order. DeepSeek Harness maintains a local copy of Cordis and its own patches. Using the upstream core for the three capabilities limits maintenance. Upgrades still require compatibility, packaging, and cleanup tests. Select the version, update the lockfile, and review licenses during implementation.

## Acceptance criteria

1. Replace the orchestration plugin and host plugin separately and run the same task. Keep the core loop and domain rules unchanged. Use module boundary checks to reject imports of concrete plugins by the core and direct implementation dependencies between plugins.
2. Test missing dependencies, duplicate bindings, cycles, and a host with static checks only. Unrelated checks remain available. Blocked operations cause no model calls, implicit fallback, or workspace writes.
3. Run two concurrent requests with different hosts. Cancel one and verify isolation. Cover partial initialization failure, execution errors, and pending user approval. Release each acquired resource exactly once.
4. Resume with the same configuration and complete only unfinished steps. Reject reuse of the plan after a plugin version change. Verify the same evidence and authorization boundaries through the actual CLI, host, and experiment entry points.

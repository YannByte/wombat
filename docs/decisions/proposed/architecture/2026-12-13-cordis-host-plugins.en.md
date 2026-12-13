# Decision note: Runtime plugins, bindings, and scopes

[中文](2026-12-13-cordis-host-plugins.md) | English

Status: proposed

## Problem

The [improvement loop](2026-12-13-harness-improvement-loop.en.md) supports interchangeable exploration strategies. If each entry point selects hosts, connects services, and releases resources separately, each new host requires changes in several callers. Parallel trials can also share state that must remain isolated. Adding dependency resolution and cleanup to a custom registry would make Wombat responsible for maintaining a plugin framework.

## Proposal

Use the upstream `cordis` core package. This supersedes the initial exclusion of Cordis from the improvement loop and retains explicit composition of built-in plugins. The change affects only service composition in the [application architecture](2026-12-09-harness-rsi-application-architecture.en.md). [Public operations](2026-12-13-host-operations.en.md) connect hosts to core plugins. The loop and domain rules remain independent of the framework. See the [decision references](../../REFERENCES.md).

### Three core concepts

Pi separates sessions from individual executions. Runtime follows this approach and manages only the services and resources for the current request. Option B uses Cordis directly for plugin registration, dependency injection, and lifecycle management. Of the three concepts, only Binding needs a separate Wombat data model.

| Concept | Question | Implementation and ownership |
|---|---|---|
| Plugin | Who provides each capability? | Core and capability plugins declare services and dependencies through Cordis. Wombat adds stable IDs, behavior revisions, and capability descriptions. |
| Binding | Which provider serves which consumer for this operation? | Runtime associates a consumer port with the selected plugin, its behavior revision, and effective configuration. Include the role, host, model, and reasoning effort when applicable. |
| Scope | Which calls share services and when are resources released? | Runtime uses Cordis Context and Fiber to manage instances. It defines isolation, cancellation, and cleanup boundaries for requests and parallel executions. A scope exists only in memory. |

Follow the [core plugin decision](2026-12-13-core-plugins.en.md). Only Runtime composition code and each plugin's `plugin.ts` registration entry may import Cordis. Core plugins call injected public services along allowed dependencies. Capability plugins implement consumer ports. Domain logic, the CLI, `protocol/`, host protocol implementations, and persistent records remain independent of Cordis. Global service lookup and event buses cannot bypass dependency rules.

### How Runtime resolves bindings

Configuration expresses intent. Runtime resolves only the dependencies of the requested operation from explicitly registered, trusted plugins. A port that requires one provider accepts exactly one binding. Ports that accept several providers preserve the configured order. For example, Evaluation can run deterministic checks followed by independent review. The same host plugin can use separate model bindings for execution and proposal.

The assembly fingerprint covers the selected bindings. Distinguish them by consumer, port, and role. Preserve meaningful order and normalize default values and field order. Each built-in plugin has a behavior revision independent of its release version. Increment it for changes to contracts, scheduling, isolation, model inputs, or evidence interpretation. Unused plugins and unrelated patches leave the fingerprint unchanged. Exclude sensitive or temporary data such as credentials and process handles from stored bindings.

Bindings describe intended execution conditions. [Evaluation](2026-12-13-evaluation-model.en.md) verifies actual conditions from execution evidence and checks differences against the plan. Hold the executor fixed for Harness comparisons. Allow planned model changes for model comparisons. Matching bindings alone cannot prove that the host loaded a candidate or that results are comparable.

### Request lifecycle

1. **Resolve.** Resolve bindings from the ports required for the operation. Report missing capabilities, multiple bindings for a single-provider port, or dependency cycles before any model call or workspace write.
2. **Activate.** Create an independent request scope for each top-level request. Cordis registers and activates selected services according to their dependencies and injects the required ports. Nested calls reuse services within the request.
3. **Invoke.** The entry point calls the core plugin's public service. Each execution that needs isolation uses a child scope for its host session, subprocesses, and temporary copy. A child inherits parent cancellation and the deadline. It can end earlier. Cancelling one branch leaves its siblings running. Progress notifications serve only display and cannot schedule work.
4. **Dispose.** On completion, pause, pending approval, cancellation, or error, stop dispatch and signal cancellation to pending operations. Bound the wait and reclaim resources. Release acquired resources even if initialization fails midway. Release dependents before providers and each resource exactly once.

Enforce a cleanup deadline independent of the task budget. On Unix, send `SIGTERM` to the owned process group, then `SIGKILL` after the grace period. Use equivalent process-tree controls on Windows. Preserve the primary error, collect cleanup errors, and report unconfirmed exits explicitly.

The first version excludes dynamic loading, hot reload, third-party plugin marketplaces, resident services, and global runtime instances shared across requests. In-process plugins share process permissions. Workspace materials cannot specify code to load.

### Hosts are plugins

The protocol defines HostId and RoleAttempt independently. Runtime provides StructuredCall. CallContext supplies an authorized read-only session, materials, time limit and budget. Runtime matches each response to its call, records attempts and handles cancellation and bounded retries. The caller supplies inputs, output constraints, a validator and a retry scope. Blind comparison passes only anonymous material and counts retries by role. Cancellation consumes a call but does not count as invalid output.

Runtime defines the shared Session and SessionProvider interfaces. Host opens a native Session with the approved directory, model and permissions. It handles messages, events, cancellation and closure. A SessionTurn contains observations from one interaction. With these interfaces in Runtime, Host can compile independently of Evaluation. The improver and executor can each obtain the capabilities they need. This requires all hosts to use a common minimum contract. Consumers define task specifications, assessment rules and proposal strategies.

Each host plugin can offer static discovery, native transcript access and sessions. Native Skill discovery and read observation are optional. Consumers coordinate [roles and isolated execution](2026-12-13-plugin-responsibilities.en.md). Resolve the target host first. Check the capabilities required by the operation. Static checks need no executor model. If a capability is missing, block only dependent operations, report the gap, and prevent silent host or model substitution.

A Host may implement a read-only task source port (TaskSource) for Workspace. Resolve a selected source reference to the current session or a specified excerpt and return native records, verifiable coverage, and gaps. Workspace checks project identity and authorization and creates the [real task execution record](2026-12-11-harness-rsi-framework-design.en.md). If the host lacks read support, accept manual material with distinct provenance.

Only Codex registers task execution and Skill trigger verification. Claude Code and DSH support static checks, static Skill discovery and selected transcript access. A trial request reports the missing capability and retains the candidate without launching a host or falling back to Codex. Inject experiment adapters only in the experiment scope. They cannot change bindings for concurrent CLI requests.

The main Skill calls public operations through the CLI, presents results, and relays user decisions. Runtime composes internal host plugins. Maintain and verify them separately.

### Request context and active time

Follow Pi’s separation of session and active execution. A host Session retains interaction context. Each Request creates a scope. A [business run (Run)](2026-12-13-core-plugins.en.md) can span requests. Each Execution releases its host session, processes, and temporary copies with its scope.

Runtime supplies a RunContext with a cancellation signal, deadline, progress sink, and restricted budget port. Child scopes inherit limits and can only shorten deadlines or operate within their allocation. Release the context with the request and rebuild it on resume. For cross-process cancellation, the owner persists the request. The lease holder checks before dispatch and during execution and signals Runtime to cancel the affected scope.

**Option B counts cumulative active time.** Use a monotonic clock for elapsed time in each `running` interval and accumulate it per run. A parent waiting on concurrent children counts elapsed time once. Its clock continues while any branch runs. Freeze the balance after reaching a safe pause and saving progress. Paused intervals for user approval, human review, current-session proposals, or gaps between requests cost no time. A continuous wall-clock deadline would consume execution time while the user waits overnight to approve a step.

- **Run limit.** At the start of each active interval, subtract time used from `timeoutMs` and derive a fresh deadline from the remainder. Resuming never resets elapsed time. At exhaustion, stop dispatch and retain results. Bounded cleanup remains available.
- **Request and call limits.** Use the earliest deadline across the request’s `stepBudgetMs`, the active run and its ancestors, and the host call timeout. Yield at a checkpoint when the request cannot fit the next call and cleanup. If a call cannot fit even a fresh request, report the limit to avoid repeated continuation without progress.
- **Interruption.** Persist accumulated time and timing evidence at checkpoints and lease renewals. After a crash, reconcile the final interval using [storage records](2026-12-13-workspace-storage.en.md). If exact reconstruction is impossible, conservatively charge up to a verifiable upper bound, capped at the remaining allowance, and flag uncertainty. Never assume the crash paused the run at the previous checkpoint.

### State, authority, and recovery

Registration and binding grant no authority to execute, grade, or write. Runtime injects ports restricted to the [user-approved scope](2026-12-13-core-plugins.en.md). Child scopes cannot broaden it. Workspace checks material reads, asset changes, writes, and undo. Evaluation checks inputs, permissions, and evidence visible to each role. [Improvement](2026-12-13-harness-improvement-loop.en.md) checks proposal and reflection materials, model roles, budget, and eligibility. Runtime handles cancellation, timeouts, and cleanup. Business modules decide whether to continue.

An evaluation or exploration can span several requests. Evaluation and Improvement freeze the relevant bindings and assembly fingerprint in their respective plans or exploration records. They save progress, consumption, and evidence references at checkpoints. Runtime keeps no separate run history and never serializes framework contexts or service instances.

On resume, resolve the relevant bindings again, check the original fingerprint, and create a new request scope. Business modules verify authorization, frozen conditions, and evidence before completing only unfinished steps. If relevant bindings change, reject continuation, preserve the earlier records, and start a separate plan or exploration. Status queries require only the capabilities needed to read stored records.

## Alternatives considered

Option A defines Wombat interfaces for Plugin, Binding, and Scope and adapts them to Cordis. This hides framework differences but requires maintaining two sets of registration and cleanup rules. Option B limits framework dependencies to composition. Upgrades require focused checks for compatibility, packaging, and resource cleanup.

Manual TypeScript composition fits fixed dependencies, but multiple entry points need consistent dependency management and cleanup order. DeepSeek Harness maintains a local copy of Cordis and its own patches. Wombat uses the upstream core to limit maintenance. Select the version, update the lockfile, and review licenses during implementation.

## Acceptance criteria

1. Replace the strategy plugin and host plugin separately and run the same task. Keep the core loop and domain rules unchanged. Use module boundary checks to reject imports of concrete plugins by the core and direct implementation dependencies between plugins.
2. Test missing dependencies, duplicate bindings, cycles, and a host with static checks only. Unrelated checks remain available. Blocked operations cause no model calls, implicit fallback, or workspace writes.
3. Run two concurrent requests with different hosts and parallel trials within one request. Test cancellation of a branch and a whole request separately. Verify that only the target scope and its children receive cancellation. Cover partial initialization failure, execution errors, and pending user approval. Release each acquired resource exactly once.
4. Rebuild the scope after interruption and complete only unfinished steps. Reordering configuration fields, updating unrelated plugins, or installing an unrelated patch must permit recovery. Reject reuse of the plan if a selected plugin's behavior revision, model, or review order changes. Verify the same evidence and authorization boundaries through the CLI, host, and experiment entry points.
5. Extend `scripts/check-module-boundaries.mjs` to enforce the composition and plugin import rules. Check single-file bundling with esbuild, measure cold startup, and simulate an unresponsive child and multiple cleanup errors.
6. Bind the same host to the executor and proposer. Verify that their model settings remain independent. Simulate an actual execution model that differs from its binding. Evaluation must detect the mismatch and reject a claim of Harness improvement based on that trial. Stored results remain accessible when the executor plugin is missing.
7. With a 30-minute allowance, run two overlapping four-minute branches from the same start, pause overnight, then resume with 26 minutes left. The parent clock continues while one branch is paused and the other runs. Verify that yielding, call timeout, cross-process cancellation, and crash takeover never reset the run limit.

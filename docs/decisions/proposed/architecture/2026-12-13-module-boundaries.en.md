# Decision note: Define modules and dependencies by state ownership

[中文](2026-12-13-module-boundaries.md) | English

Status: proposed

## Problem

A monthly report can be a direct trial, a candidate in an improvement loop, or a regression case. These paths need consistent verdicts but have different budgets, recovery points, and stop conditions. If a trial also reads the active session, schedules another round, or updates a suite, one caller can alter the results of another. Granting write access to code that proposes or selects candidates also puts the real workspace at risk.

## Proposal

The [core plugin decision](2026-12-13-core-plugins.en.md) supersedes the top-level split and dependency graph below. Workspace owns revisions and writes. Evaluation owns trials and suite runs. Improvement owns exploration. Single-writer ownership, authorization, recovery, and conflict protection still apply.

Define [module boundaries and dependencies](../../../development/architecture.en.md) by who can change each record. Each decision has one writer. Identify the rules that are independent of the interface, model, and file system. Let their consumers declare the ports they need. Module boundaries are independent of npm packages, processes, and distribution units.

### Separate three lifetimes

- **A request** manages authorization, injected services, and cleanup. On resume, check original scope and current permissions under [noninteractive execution](2026-12-18-noninteractive-execution.en.md). Closing a scope need not complete a persistent task.
- **A trial** records execution and verdicts under frozen conditions. A failed execution may retain partial evidence. If only review stops, reuse the completed execution. Direct checks, improvement, and regression share one trial entry point. They cannot give Trial callbacks that control the parent workflow.
- **An exploration or regression batch** owns its plan and progress. Exploration decides what to try and retain. Regression follows its case list without choosing a global winner. Both use stable references to trials and check committed results before resuming incomplete work.

### Align dependencies with authority

Revision records diffs without access to the real target's write port. Trial receives an isolated copy and materials visible to the role. Apply can read the specified revision but cannot initiate proposals or trials. A request handler passes the explicitly requested and permitted operation, exact revision, and preconditions to Apply, which rechecks them under lock. In-process dependency rules guard against mistakes. They cannot isolate untrusted code.

Consumers define narrow interfaces. Plugins depend on these interfaces. Composition checks capabilities, versions, and lifetimes. Translate public formats at entry points. Storage adapters persist records according to each owner's contract. Global service lookup, mutable shared state, direct access to another module's storage, and event callbacks cannot bypass the dependency rules.

### Relationship to earlier decisions

This decision supersedes the directory-based division in the [application architecture](2026-12-09-harness-rsi-application-architecture.en.md) and the four-context implementation constraint in the [framework design](2026-12-11-harness-rsi-framework-design.en.md). Both retain their public operations, revision identities, evidence, and recovery semantics. [Improver](2026-12-14-improvement-contract.en.md) owns method orchestration. The [Agent plugin](2026-12-13-cordis-host-plugins.en.md) composition responsibilities still apply.

Workspace owns [Case and Suite](2026-12-12-evaluation-cases-design.en.md) definitions. Evaluation owns run progress. The [shared operation contract](2026-12-13-host-operations.en.md) defines continuation across requests. File locations in the original [review report](2026-12-12-local-review-report.en.md) and [local workspace](2026-12-12-wombat-workspace.en.md) decisions illustrate earlier implementation choices. Their behavior, isolation, data, and acceptance requirements still apply.

## Alternatives considered

Keeping delivery directories as boundaries minimizes file moves but leaves trial control and write permissions unclear inside each directory. Giving proposal, execution, and evaluation plugins their own storage simplifies replacement of an entire stage but risks changing history and eligibility rules with each strategy. State ownership requires explicit references and data conversion at boundaries. It lets callers share the same trial and resume independently. Only replaceable capabilities and external operations need injection. Pure rules use direct calls.

## Acceptance criteria

1. Check imports against the architecture graph. Boundary checks or port constraints must reject direct Agent plugin imports by the core, callbacks from Trial into Improvement, writes from reports, direct dependencies between plugin implementations, and cycles.
2. Direct verification, exploration, and regression produce the same verdict for identical frozen inputs and evidence. Direct verification creates no exploration or suite. Regression makes no proposals. Replacing the strategy preserves eligibility rules.
3. Interrupt after execution, during review, and after committing a selection. Resume without repeating execution, charging the same budget twice, or repeating selection. Cancelling one concurrent request leaves the other unaffected.
4. An Agent with static interpretation alone suffices for checks. A trial with missing capabilities stops before any model call. Changing Agents affects only registration and port implementations. A plugin version change leaves the original plan available for review.
5. Attempts to obtain real write access through candidate creation, trials, reports, or regression fail. Edit the target after approval and verify that both apply and undo protect the new content.

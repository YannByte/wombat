# Decision note: CLI execution without interactive approvals

[中文](2026-12-18-noninteractive-execution.md) | English

Status: proposed

## Problem

A caller selects materials, models and a budget. Saving two cases, starting a comparison and confirming a lesson still require four terminal decisions. Retries return the same pending requests. The operations have not started, and the caller cannot proceed without interaction. A terminal can accept keystrokes. It cannot establish the operator’s identity or authority.

## Proposal

**Execute directly within permitted scope by default.** Wombat creates no approval requests, waits for no terminal input for authorization and accepts no approval flags. Users, scripts and Agents invoke the same operations through named commands. The caller obtains the necessary authority. The host can retain its own prompts. Wombat independently checks permissions, materials, evidence, versions and budget for each operation. The execution environment restricts file, network and process access.

This decision supersedes approval records and waits in [core plugins](2026-12-13-core-plugins.en.md), approval queries and recovery in [operations](2026-12-13-host-operations.en.md), and the approval queue in [storage](2026-12-13-workspace-storage.en.md). It also replaces terminal approval requirements in [CLI delivery](2026-12-17-cli-only.en.md), [framework design](2026-12-11-harness-rsi-framework-design.en.md), [module boundaries](2026-12-13-module-boundaries.en.md) and the [improvement loop](2026-12-13-harness-improvement-loop.en.md). The caller and execution policy enforce authorization requirements in other decisions. Keep role isolation, independent reviews, lesson confirmation, diff review and write protections. See the [CLI guide](../../../guides/cli.en.md) for released behavior.

### Who controls execution

- **Callers** specify the task and permitted effects. A direct user selects commands. For delegated work, the host restricts the Agent’s commands and resources. Access to Wombat cannot prove that a person reviewed a diff.
- **Runtime** intersects the declared effects, trusted execution policy, frozen plan and current environment restrictions. Operations without a plan still obey the other limits. Give each module only the capabilities it needs. Child runs can only narrow scope.
- **Responsible modules** verify actual paths, material digests, ownership, services, permissions and remaining budget. Operation IDs, continuation tokens, conversation text, repository files and caller-supplied approval fields cannot extend scope.

Safe defaults and trusted configuration under the caller’s control define the execution policy. Ordinary local tasks need no approval configuration. Task files, scripts and candidates in a workspace can only request or narrow scope. Local read access grants no permission to send data to a model or export it. Reject affected operations if sensitive data access, service destinations, write targets or isolation cannot be verified. If the Agent shares the caller’s system identity and can edit the policy, the CLI cannot independently establish human intent. For enforced separation, the host or operating system must restrict access to policy and write capabilities.

### Operations and limits

| Operation | Permitted behavior | Prohibited implicit effects |
|---|---|---|
| Queries and static checks | Read selected sources directly and report evidence and gaps | Start models, run inspected scripts or expand private material access |
| Local assets | Save requested Cases, Suites and Lesson drafts after ownership and version checks. Explicit `lesson confirm` binds exact content and evidence. Confirm again after edits | Reuse drafts automatically, treat confirmation as a successful holdout test or write a project Skill |
| Planning and execution | A preview starts no trial. Run an execution request directly when prerequisites hold. Cover all planned cases, roles, reviews and retries. Reserve budget before dispatch | Add models, reflection, materials, tools, retries or budget by default |
| Candidates and deliverables | Generate, run and recheck in isolation. Archive candidates and deliverables | Modify the real project automatically after selection or successful evaluation |
| Apply, undo and export | Invoke `apply`, `undo` or export separately and explicitly. Proceed directly within scope. Verify selected materials, destination and redaction requirements for export | Use trial access for real writes, overwrite later edits or silently export raw traces |

An explicit operation states intent and grants no permission. Before application, recheck the reviewed cumulative diff, exact revision, activation version and required evidence. Workspace checks targets and dependencies under lock and issues a receipt on success. Undo requires the original receipt and a check of the state after the write. Retrieve prior results by operation ID and input fingerprint. Investigate unknown outcomes before retrying.

### Stopping and recovering

For insufficient scope, return `failed`, a stable reason code, the affected step and a safe recovery action. Distinguish policy denial, environment denial, version conflict and insufficient budget. Keep committed progress. Read-only checks remain independently available. Use `waiting` for choices, missing input, independent review or explicit resume. Never wait for Wombat approval. Only a time slice yield permits automatic continuation.

On resume, check both original scope and current restrictions. Tighter limits apply to subsequent dispatches immediately. Relaxing policy cannot extend a frozen plan. Changes to materials, services, permissions or budget require a new plan. Never reset usage, charge twice or repeat writes.

Remove `system approve`, approval queues, approval IDs and `awaiting_approval`. Old decisions and pending requests never trigger execution or confer permission. Preserve historical files. Explain when an unsupported record requires a new plan. Keep all evidence and version requirements.

## Alternatives considered

Per-operation approval exposes each effect but prevents unattended work. One approval per plan reduces interruptions but still needs a trusted interface, decision storage and expiry rules. A global auto-approve switch obscures the difference between allowed work and additional effects. With explicit operations and policy checks, hosts must constrain callers. Wombat must enforce scope consistently across all entry paths.

## Acceptance criteria

1. In a temporary project without a TTY or Codex, save two valid Cases, create a Suite and confirm a local Lesson with existing evidence. Expect no approval records, prompts or model calls. Unconfirmed lessons remain ineligible for reuse.
2. With isolation available, complete comparisons, suite runs and exploration through native commands. Each path requires zero Wombat approvals. Check actual models, materials, usage and budget. Verify that the real project remains unchanged.
3. Test forged approval, paths outside scope, extra models, excess concurrency, unauthorized exports and insufficient isolation. Reject affected steps, explain why and retain completed results. Never switch services to evade a host denial.
4. Recover from interruption with tighter permissions, exhausted budget, repeated continuation and old pending decisions. Do not expand authority, start historical requests or duplicate charges.
5. Explicitly apply and undo within scope without reading a terminal. Reject substituted revisions, dependencies, activation versions, evidence or receipts. After a lost response, replaying the same request only returns its previous result.

# Decision Note: Evidence for Native trials and independent reviews

[中文](2026-12-23-native-trials.md) | English

Status: proposed

## Problem

Users want to decide in the original conversation whether to keep a rule. The current Agent knows the correction. This helps drafting but can bias a comparison. Starting an Agent CLI without permission bypasses host delegation, visibility and cancellation. A subagent reply alone cannot establish which materials it saw, which copy it used or what it changed.

## Proposal

This proposal supports the first [goal-driven improvement](../product/2026-11-20-harness-improvement.en.md#from-advice-to-adoption) journey. To preserve host scheduling and cancellation, the original proposal required fresh host subagents for all formal trials and independent semantic reviews. It excluded the independent sessions allowed by [Host Native](2026-12-22-host-native.en.md). [Executor selection by task](2026-12-23-native-execution.en.md) supersedes that restriction. The evidence and delivery requirements below remain.

The current Agent keeps the conversation context. It interprets the goal, drafts changes, suggests cases, requests permission and explains results. Isolated execution follows the [trial lifecycle](2026-12-19-evaluation-trial-lifecycle.en.md). Evaluation owns trial identity, seals evidence and verifies conclusions. Verify Codex first and other hosts separately.

### From conversation to adoption

1. **Identify the goal.** For explanation or advice alone, finish in the conversation without a trial. If the user did not select Wombat, get consent before invoking it. Keep reusable behavior, triggers and exceptions in the draft. Leave one-time deliverables in the task. For an existing candidate, check the reviewed revision directly.
2. **Define scope.** The current Agent suggests tasks and constraints to preserve. Evaluation uses the Evaluator’s method to select required tasks and checks existing evidence. For a single-task question, verify only the original task. For long-term adoption, add a related task that changes the specific request. Agree in advance on what must stay unchanged. Match the project, task, inputs, revision, model, environment and scoring rules before reusing results.
3. **Check feasibility and authority.** Use the same checks for preview and execution. Check the project root, task directory, instruction scope, inputs, the selected executor’s capabilities and evidence sources, isolation and permitted tools. Show both versions, materials, executors and the remaining trial and review counts. Check permission for delegation, extra models and material transfer separately. A preview dispatches no work. Recheck permissions and comparability when scope expands or conditions change.
4. **Hand off each trial.** Evaluation freezes the plan. It binds each authorized trial to a task, version, round, environment fingerprint and unique trial reference. Environment prepares a separate copy per trial from the same inputs. The Evaluation trial runner installs only the instructions for that side. Through the Agent plugin, Evaluation submits the frozen task to a fresh, authorized Agent CLI session. Exclude the parent conversation, correction, reference answers, grading rules, proposal rationale, version labels and other trial results. Exclude Wombat guidance unless it is the asset under test.
5. **Verify and review.** Collect results by trial reference. Evaluation verifies the executor, context origin, actual model, instruction loading, isolation, command trace and deliverable changes. Obtain evidence through controlled channels. Executor claims alone are insufficient. Run deterministic checks first. For semantic review, use a different read-only reviewer in a fresh context with only authorized review materials. Verify anonymity separately for blind review. Executors cannot grade their own results.
6. **Deliver the decision.** Evaluation recommends adoption, keeping the original or deferral based on required coverage, gains, preserved constraints and scope violations. The user decides whether to adopt. The current Agent leads with the recommendation and risks, then explains the sample and gaps. CLI, Native and reports share the assessment. Before applying, resolve the required evidence for the revision automatically and check dependencies and current files. Apply and undo require separate permission. In a later session, find records by project, goal and file. Distinguish past conclusions from current state. Reading never reruns a trial.

Keep control data separate from the task. Evaluation binds the session and copy to the trial reference. Give the executor only the original task and permitted inputs and tools. The Agent plugin supplies verifiable session events. Evaluation collects changes through the restricted Environment interface. It matches both sources to the same trial before scoring.

### Plugin boundaries

| Owner | Responsibility |
|---|---|
| Native interface and host | The Skill routes requests and reminds the Agent about permission. The current Agent manages subagents through host tools and tracks and cancels independent runs through business operations. Under the [separate CLI decision](2026-12-22-native-cli.en.md), `wombat-native` handles named operations, handoffs and queries only. The interface cannot assemble specialist prompts or declare a pass. |
| Diagnosis | Under the [diagnostic Agent decision](2026-12-23-diagnosis-agents.en.md), verify observations and references. A diagnostic opinion can inform a draft. It cannot establish trial results. |
| Improvement and Improver | Improvement constrains the goal, edit scope and candidate provenance. It requests verification as needed. The Improver supplies the method and guidance for drafting reusable rules. Direct drafting needs no exploration. |
| Evaluation and Evaluator | Evaluation owns the plan, trials, evidence references, handoff state and adoption recommendation. The Evaluator defines required coverage, pairing, repetitions, comparability and review policy. Keep the [evaluation boundaries](2026-12-19-evaluation-boundaries.en.md). |
| Scorer | Check commands and deliverable boundaries against frozen criteria. Supply semantic review instructions, material views and reply constraints. Validate references and reasoning. The Scorer cannot dispatch work. |
| Agent | Adapt host delegation and Agent CLI sessions. Check context, working directory, isolation, loading and execution evidence. Confirm cancellation outcomes. Identify unverifiable conditions. |
| Environment | Use the [environment port](2026-12-19-execution-environment.en.md) to check, create and release isolated copies. Restrict files, tools and network access. Only the assigned trial can write to its copy. |
| Workspace and Storage | Workspace checks the project, materials, revision, apply and undo conditions and keeps receipts. Storage persists records by owner and supports project queries. Record owners validate references. |
| Application host and Runtime | Assemble required plugins, limit effects, propagate cancellation and dispose scopes. Evaluation owns trial state across calls. Add no resident scheduler. |

### Interruption and missing evidence

If a trial cannot be confined to its assigned copy or a required capability is known to be missing, stop before dispatch. Keep drafts and pending work and explain how to resume. When independence or loading cannot be verified after execution, mark the affected conclusion unconfirmed. Subagents that inherited answers can only assist analysis. Switching interfaces can retrieve a record but cannot transfer pending execution automatically.

Hold no write lock during a handoff. On cancellation, stop dispatch. Each executor stops its active work. Evaluation records the request and confirmed termination separately. Keep the copy isolated and unavailable for reuse until termination is confirmed. Collect live evidence before releasing the copy. Clean up even if sealing fails. Recheck permissions, inputs and state on resume. Complete only missing work. Count identical submissions once and reject conflicting or stale replies without replacing the record.

## Alternatives considered

- Repeating the task in the main conversation retains context but exposes the known answer to the trial.
- Starting an Agent CLI silently reuses unattended execution but prevents users from managing delegation and cancellation through the host.
- The original host-only proposal with Evaluation verification preserves the conversation and shared evidence rules. Hosts with limited capabilities can provide only partial results.

## Acceptance criteria

1. Use the installed Codex plugin in an isolated copy of a real repository. Verify `scripts/AGENTS.md` from the repository root. Check the working directory, actual loading and permitted Node.js tests. Cover available, missing and unsupported tools. When blocked, start no model, keep the project and preserve isolation.
2. With no reusable evidence and permission to test long-term adoption, run the original and related tasks against the baseline and the same candidate. Verify four trials, four fresh contexts and four isolated copies. Count independent reviews separately. With permission for the original task only, run at most its two sides. Reuse comparable evidence and fill only gaps. Users need not switch workspaces, assemble commands or supply internal IDs.
3. The original task explains `--codex`. The related task explains only `--no-modify-path`. If the candidate adds an out-of-scope `--codex` explanation to the related task, recommend keeping the original even if all three checks pass. With only a candidate sample, report the violation without quantifying relative regression. Without related-task evidence, mark transfer unconfirmed.
4. Distinguish observing only `--codex -h`, a nonzero exit from default-mode `-h` and an incomplete trace. In the first case, say only that default mode was not checked separately. The last exit code in a semicolon-separated sequence cannot establish that all commands passed. Check that conversation, terminal and offline report agree on evidence and advice. Count tasks, checks and trials separately.
5. Test contaminated context, missing isolation, loss of anonymity, unconfirmed cancellation, recovery and duplicate replies. Verify no unauthorized substitution, Native budget, repeated execution or double counting. Use a separate qualified revision to test authorized application, the receipt, retrieval in a new session, separately authorized undo and protection of later edits.

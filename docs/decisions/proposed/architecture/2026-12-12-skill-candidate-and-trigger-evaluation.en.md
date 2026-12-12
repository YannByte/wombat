# Decision note: Skill candidate structure and trigger verification

[中文](2026-12-12-skill-candidate-and-trigger-evaluation.md) | English

Status: proposed

## Problem

The [detailed Harness RSI framework design](2026-12-11-harness-rsi-framework-design.en.md) defines shared candidate revisions, evaluation plans, and workspace write boundaries. Skill creation and updates carry distinct constraints: discovery metadata and body content serve different runtime roles, new vs. updated Skills require different baseline layouts, artifact-feedback rounds must separate Skill edits from criteria changes, and `description` trigger accuracy cannot be verified from a single task deliverable alone. This proposal defines the Skill candidate structure, artifact-feedback iteration loop, and isolated trigger verification rules for Slice 2.

## Proposal

### Skill candidate structure and baseline boundaries

Following Codex `skill-creator` and Anthropic Skill Creator, start from representative requests and expected deliverables, checking whether an existing Skill already covers the workflow before deciding to update it, add a reusable workflow, or keep the current state. Proposals must state which decision each new instruction should affect and whether its source is a user convention or an observed run; one-off practices remain task evidence until later tasks confirm applicability. See the [references](../../REFERENCES.md) for the workflow and roles.

| Skill part | Authoring and runtime boundary |
|---|---|
| Discovery metadata | Match `name` to the directory and state purpose and applicable requests in `description`; validate against the target host's discovery order and format, citing evidence for duplicates or shadowing in the same scope. |
| `SKILL.md` body | State user goal, consequential decisions, necessary constraints, and acceptance requirements; keep behavior-changing guidance in the entry point and link out to details as needed. |
| `references/`, `scripts/`, and `assets/` | Propose resources only when a concrete task proves their value; single-file slices freeze and mount existing explicit dependencies, deferring new resources or scripts to multi-file candidates with separate script execution authorization and verification. |
| Cases, reports, and lessons | Store these in Wombat's local data directory with revision and evidence references (new reusable trigger sets and review pages live under `cases/` and `reports/` in the [dedicated per-project Wombat workspace](2026-12-12-wombat-workspace.en.md)), keeping only task-execution material in the workspace Skill. |

For a new Skill, the baseline is the same workspace without the target Skill; for an update, the baseline uses the original Skill. Both copies mount in the host's native layout with identical other visible instructions and discovered Skills, restoring declared dependencies from the snapshot and rechecking them before application. Creating a Skill may create required directories within the verified discovery scope; the application record tracks only directories created by that application so undo removes the created file and empty created directories while preserving any files added later by the user.

### Iteration driven by artifact feedback

Skill iteration can start from a user-selected task excerpt or an existing draft, reusing the plan-freezing, isolated execution, and revision-review mechanism from the [detailed framework design](2026-12-11-harness-rsi-framework-design.en.md) to narrow issues round by round from concrete artifact feedback:

| Step | User interaction and output in Skill iteration |
|---|---|
| Define the intent | Extract the goal, corrections, required tools and materials, deliverables, and in-scope vs. out-of-scope requests; reuse evidence-backed facts and ask only about gaps that affect behavior or acceptance. |
| Plan paired trials | Present natural requests, baseline and candidate, preservation criteria, and expected session count; launch paired trials in the same execution window when feasible, running in parallel when isolation and budget allow or rechecking frozen conditions before each run. |
| Review and diagnose next revision | Show baseline and candidate artifacts, itemized verdicts, and necessary traces side by side, binding user feedback to specific trials, criteria, or artifacts and locating issues in discovery metadata, instructions, materials, or criteria. Editing the Skill creates a new candidate revision; changing criteria creates a new evaluation plan while retaining original results. |

### Isolated verification of trigger descriptions

The `description` helps applicable requests find the Skill while keeping nearby out-of-scope requests from misrouting into it. To verify trigger descriptions, hold the body, resources, model, host, and visible Skills fixed so the description is the sole controlled variable; prepare representative prompts, near-miss prompts, and an independent holdout confirmed by the user or case owner, and run natural requests to record correct activation, correct non-activation, missed activation, false activation, and unconfirmed outcomes from host evidence. Forced invocation supports installation checks only; separate artifact criteria establish task completion.

When iterative description tuning is needed, select a candidate on development cases and verify the chosen revision on the holdout; if a later edit draws on holdout outcomes, select fresh unused prompts for final confirmation. Case counts, repeat counts, and deadlines follow task budget and host capabilities, and evidence gaps are reported whenever the host cannot distinguish discovery, loading, or use. Persistent trigger Case storage, AI-assisted drafting, and raising the per-run limit to 24 probes are specified in [evaluation Case technical design](2026-12-12-evaluation-cases-design.en.md).

## Alternatives considered

Evaluating description edits together with body edits in one task run saves sessions, but cannot distinguish missed activation from weak body instructions; iteratively tuning and reporting accuracy on the same prompt set risks overfitting. Separating installation checks, isolated trigger evaluation, and artifact acceptance—with a development/holdout split—requires preparing extra near-miss and holdout prompts, yet cleanly localizes trigger issues while reusing the shared evidence model.

## Acceptance criteria

- **Skill baselines, layout, and triggering:** Create and update a Skill from a selected task with distinct create and update baselines, verifying discovery in the target host's native layout without affecting the baseline; test normal requests, near-miss requests, and explicit invocation separately for activation, misrouting, and installation, and verify creation undo restores directory state while preserving later user files.
- **Artifact-feedback iteration:** Run two artifact-review rounds on a Skill change tracing feedback to each revision and artifact, verifying the second round runs on a new revision; if feedback modifies a criterion, require a new evaluation plan while keeping prior verdicts traceable.
- **Isolated trigger-description tuning:** Edit only the trigger description with body and resources fixed, comparing baseline and candidate on normal, near-miss, and unused holdout requests to report missed activation, false activation, and insufficient evidence independently while keeping deliverable acceptance separate.

# Decision Note: Use five domain modules for evidence analysis and an application service for diagnosis runs

[中文](2026-12-21-diagnosis-analysis.md) | English

Status: proposed

## Problem

In each of two tasks, the same required test suite fails to start at the repository root, then passes in `app/`. The session for task A shows that the Agent loaded a Skill that required tests at the root. Task B retains only the commands and their results. The Skill has since changed. Both detours merit attention. Can we attribute both to one defect? Can the original report still explain the decision after a configuration fix?

The same trace supports observation, attribution and consolidation. Separate model calls on the full log repeat costs and can produce conflicting step references.

## Proposal

Separate trace modeling from behavioral analysis inside the same [Diagnosis plugin](2026-12-21-diagnosis-plugin.en.md). Five domain modules make judgments. One application service, `DiagnosisService`, coordinates calls, persistence and handoffs. Use package-local types and functions. Bind external capabilities on demand. Follow the [domain model](2026-12-21-diagnosis-model.en.md) for record identity and the [product decision](../product/2026-11-20-harness-improvement.en.md#diagnosis) for authorization and user interaction.

Follow [HarnessFix](../../REFERENCES.md) in locating symptoms from outcomes, tracing responsible steps and consolidating common mechanisms. Wombat places symptom localization in behavioral analysis. Users can inspect evidence before attribution, including deviations in tasks that ultimately succeeded.

### Module contracts

| Module | Inputs | Outputs | Decision |
|---|---|---|---|
| Static analysis | Check scope, rule revisions, Workspace facts | CheckResult, Finding | Does the current or specified version violate a rule? |
| Trace modeling | Authorized events from an execution and evidence of versions at that time | HTIR, coverage gaps | Which steps, dependencies and observable effects occurred? |
| Behavioral analysis | HTIR, goal and acceptance results | BehaviorSignal inside Diagnosis | What deviation occurred and what supports it? |
| Attribution | Same evidence, symptom and optional static findings | Optional attribution in Diagnosis | Which step affected the outcome and how? |
| Flaw consolidation | Diagnoses and counterexamples in this run | Flaw, grouping evidence and impact | Which tasks share a mechanism? |

Run the first two modules locally. Without a model, show only verifiable expectations, actions and results. Mark semantic analysis as unperformed. Use one read-only [Agent inquiry](2026-12-23-diagnosis-agents.en.md) for observation and attribution. Keep grounded symptoms even when causes are unknown. Static findings can stand alone.

### 1. Static analysis

Keep the [rule criteria and repair safeguards](2026-12-14-rule-based-improvement.en.md). Select rules by target, scope and version. Workspace supplies facts. Each rule independently returns passed, issue, unconfirmed or not applicable. Fix the target version, rule revisions, fact and assembly fingerprints, coverage and all findings in the check result. Distinguish a missing fact from a confirmed absence.

Use check references to read the necessary fields of complete records. CLI summaries can omit entries, so their length cannot establish impact. For historical links, verify the asset identity, version, location and scope. A current violation provides a lead only. For deterministic repairs, pass the exact Finding reference for the improvement workflow to verify again. A recheck creates a new result and preserves the original reference and differences in conditions.

### 2. Trace modeling

Agent plugins interpret native formats. Workspace checks the project and authorization. Resolve only the materials specified by explicit task references. Use a separate read-only history capability for time windows. Bulk discovery does not import every record as a Task. Trace modeling consumes events with established execution boundaries. It cannot search Agent directories.

The [trace modeling decision](2026-12-21-trace-modeling.en.md) defines event matching, effects, relationships, implementation anchors and coverage. Provide behavioral analysis and attribution with the same versioned ExecutionTrace (HTIR). Both consumers check coverage for their own evidence requirements. They cannot reinterpret raw events separately or fill gaps with current assets.

### 3. Behavioral analysis

Follow HarnessFix’s `failure_manifestation`. Describe each deviation from the expectation in one concrete sentence. Keep the task, execution, steps, basis for the expectation, outcome and recovery evidence. Do not predefine symptom categories. Success does not erase an earlier deviation. Without a known expectation, report facts and gaps only. Deduplicate using the execution and evidence for the deviation, independent of phrasing.

Extract requirements from the authorized request independently of recorded calls. Inferring the goal from executed commands hides omitted work. Match each requirement to its results by target and scope. A deployment ban does not cancel a request to run tests. Keep failures of uncertain relevance and their gaps separate. Distinguish independent suites and later failures after recovery.

Group repeated symptoms separately from comparable tasks and common causes. Compare equivalent requests by actions, prohibitions, order, scope and execution conditions. Keep unrecognized qualifiers distinct. Different goals can exhibit the same error. Omit a combined rate in that case. Count only supported occurrences and verified counterexamples. Deduplicate tasks, intervals and usage separately. Keep unknowns visible.

### 4. Attribution

`Diagnoser` follows the individual inquiry below. `failure_reason` explains the event chain and trigger. `agent_design_issue` identifies the Harness decision that enabled the behavior and explains how. The first may be known while the second remains unknown. `affected_component` names the component on the historical anchor. A responsible step ID can also resolve to this component. Keep candidates, verified responsible steps and versioned implementation references distinct. Distinguish external causes. Severity describes impact. Confidence describes certainty about the explanation. Both can be unknown.

1. **Check the observation.** Start from the deviation and outcome cited by the signal. Verify the linked steps and coverage gaps. The final step does not automatically bear responsibility.
2. **Trace the evidence back.** Start at outcome anchors and relevant steps. Follow data and control links backward and rank candidates using external effects and implementation anchors. Prioritize direct evidence and complete paths. A text match, temporal order or final position cannot assign responsibility. Report unexamined paths when scope or cost limits stop the search.
3. **Assess responsibility.** For each candidate, explain how it introduced, propagated, failed to reveal, failed to constrain or failed to verify the deviation. List supporting evidence, counterexamples, rejection reasons and the smallest test that can distinguish explanations. Allow multiple responsible steps, competing hypotheses or an unknown result. Missing events cannot assign responsibility to the last visible step.
4. **Map responsibilities.** For supported Harness mechanisms, identify one or more [ETCLOVG responsibilities](2026-12-21-etclovg.en.md) and the exact assets. Retain separate explanations for model choices, external outages and changed requirements. An outage and a flawed Harness recovery policy can coexist. Each needs its own evidence. Without a reliable anchor, leave the edit location unspecified.

For example, A failed at the root and passed after switching directories. Record the root-directory requirement as a design flaw only if the historical Skill was loaded and evidence connects it to that call. B has only the two results, so the cause remains unknown even with the same symptom.

When supported, `defect_class` takes one of the nine [HarnessFix registry](../../REFERENCES.md) identifiers. These are `termination`, `tool_affordance`, `parsing`, `verification`, `protocol`, `context`, `orchestration`, `state_mutation` and `completion_without_effect`. Otherwise leave it null and keep the explanation in natural language. The class describes the design flaw. ETCLOVG identifies one or more responsibilities. Neither restricts symptom descriptions.

### 5. Flaw consolidation

Follow HarnessFix in two steps. Group diagnoses by implicated ETCLOVG layer. One diagnosis can enter multiple groups. Show diagnoses without supported layers separately. Within each group, compare root cause explanations, responsible steps, implementation anchors and counterexamples. Create a Flaw only for a common mechanism supported by evidence. Use evidence from this diagnosis for model-assisted semantic grouping. Keep uncertain cases separate.

The model evaluates equivalent descriptions of the mechanism. The program checks distinct completed tasks, compatible conditions, layer, defect class, implementation, location, version, supporting steps and counterevidence. Identical wording cannot substitute for these checks. When the same mechanism appears in several groups, combine diagnosis references and count distinct tasks once. Save groups with this run. New evidence affects new reports only. A single severe risk can be shown immediately. Recurrence requires multiple independent tasks.

Report impacts of observations and attributed defects separately. Suppose 6 of 12 assessable comparable tasks took a detour and only 2 can be linked to the same mechanism in one Skill version. Report 6/12 and 2 supported cases for that defect. If the number of tasks that loaded that version is unknown, omit the defect rate. Controlled trials and repeated parsing add no real tasks.

### 6. Prompts and response validation

Diagnosis supplies the [trace prompt](../../../../plugins/diagnosis/src/domain/trace.ts) and [screening, inquiry and consolidation prompts](../../../../plugins/diagnosis/src/domain/prompts.ts) and shares field definitions with [inquiry and consolidation validation](../../../../plugins/diagnosis/src/domain/attribution.ts). Each prompt specifies the order of checks and the evidence needed for each conclusion. Entry points append only the authorized evidence access method and handoff format. This keeps the prompt, input and validation rules together without a second protocol in documentation examples.

| Role | Checks and stopping conditions |
|---|---|
| Screening, `triage` | Check the goal, requirements, prohibitions, corrections and acceptance criteria before reviewing actions. Look for unmet requirements even when all calls succeeded. Select or defer each execution exactly once. Deferral does not establish success. |
| Trace links, `trace` | Check paraphrases or summaries only for candidate spans. Cite both spans, direction and steps. Report missing evidence. Use candidate links only to locate evidence. |
| Individual inquiry, `diagnoser` | Compare intended and actual effects. Locate the deviation and trace its trigger through steps and state changes. Check recovery, counterevidence and alternatives before verifying the implementation used at the time. Propose a minimal check and the expected change. One task can yield several observations or only gaps. |
| Consolidation, `consolidator` | Review verified diagnoses and their historical evidence by layer. Give the common mechanism and supporting steps for each member. Assign each diagnosis once per layer or explicitly leave it unmerged. Keep cases with unresolved contrary evidence separate. |

The [workspace investigation prompt](../../../../plugins/diagnosis/src/domain/prompts.ts) uses [HarnessFix](../../REFERENCES.md)'s SWE-bench template as its sole base. The [verbatim passages](../../../../plugins/diagnosis/src/domain/harnessfix.ts) cite a pinned revision. Keep the role, implementation checks, six analysis steps and design flaw requirements. A benchmark starts with a known failure. A workspace review first compares the goal and corrections with actual results and the final answer. Check successful tasks for detours and recovery. Allow no diagnosis when evidence establishes no deviation.

Ground the host, runtime conditions, instructions and scripts in this execution. Current configuration only supplies leads. Replace benchmark files and commands with step evidence and file submission with a structured result. Leave missing model call counts, limits and acceptance outcomes unknown. Start with the last four exception, submission or verification steps. Fall back to the final four steps only when none match. Position cannot assign responsibility.

Select additional questions from evidence. Use Terminal-Bench tool and verification checks for terminal actions. With an obstacle and a recorded answer, use GAIA to examine remaining alternatives. When effect evidence exists, use AppWorld to distinguish claimed completion, missing effects and unintended changes. A nonzero exit cannot establish both a failed patch and a wrong answer. Screening and semantic links are workspace extensions. A separate consolidation prompt uses upstream layer grouping and semantic clustering. Improvement owns the repair plan.

Use [trace coverage](2026-12-21-trace-modeling.en.md) to distinguish an unobserved action, a confirmed omission and an invocation without the expected effect. Return concise conclusions, references, impact, uncertainties and a verification method. Save valid gaps alongside verified findings. Allow a response with gaps alone. Reject fabricated references, unauthorized materials, stale versions and attribution that contradicts the evidence. Preserve the original observations.

### 7. Execution and replay

`DiagnosisService` checks scope, calls the modules and produces the [product report](../product/2026-11-20-harness-improvement.en.md#diagnosis). For independent model calls, reserve session capacity for individual diagnoses before optional semantic analysis and consolidation. Execute in order of graph construction, optional screening, optional link inference, individual inquiry and consolidation. When capacity is limited, follow selection order for references or most recent end time for history. List uncovered tasks and stages. Unanalyzed tasks cannot count as clean.

For each call check shape, references, execution ownership, versions and evidence content. Reject unauthorized transmission. Ignore unparseable responses and report gaps for unsupported observations. Retain verified observations even if attribution fails. Model responses grant no write authority. Never retry automatically without a new request.

Reuse existing call records for program version, template and input fingerprints, model settings, references to original inputs and responses, usage and validation results. Replay parsing, validation and grouping with fixed inputs and responses. Compare references and conclusions. Report when expired materials prevent replay. A fresh model call creates a new run and can change the wording.

### 8. Independent diagnosis evaluation

Reuse [Evaluation](2026-12-13-evaluation-model.en.md) and Cases. Select authorized failures, successes, recoveries, external faults and records with gaps. Independent reviewers label responsible steps, causes, anchors, layers and acceptable operators. Include valid alternatives, unknowns and counterexamples. Adjudicate disagreements first. Keep related tasks and variants in the same split. Exclude held-out cases and answers from prompt development, rules and proposals.

Compare native events with HTIR on the same cases. Fix the task, visible evidence, model, budget and diagnosis prompt. Both arms receive the same historical assets and evaluation materials. Vary only trace representation. Record truncation and preprocessing cost. Use identical evidence access and operator scope for the proposal step. Assess operator choice without writes.

Following Table V, report accuracy for steps, causes, anchors and operators, and macro-F1 across layers. Compare step and anchor references against acceptable sets of original evidence positions. Have blind reviewers compare causal mechanisms. Check operators against accepted choices. Count omissions as errors on applicable labeled cases. Report incorrect attribution on unknown cases, unsupported claims, coverage, usage and duration separately. Show numerators, denominators and differences for both arms. Upstream scores do not set local acceptance thresholds.

## Alternatives considered

Keeping reconstruction inside behavioral analysis reduces initial interfaces but makes behavioral analysis and attribution interpret the same events independently. Separate trace modeling requires source references and version invalidation rules. It gives all consumers consistent step identities and reviewable relationships. Requiring attribution and grouping for every signal would hide real detours that lack historical versions. Stopping at a signal allows users to focus further investigation on high-impact issues.

## Acceptance criteria

1. Interleave two concurrent calls from one execution, reorder responses and remove one response. Pair by call ID and leave the missing result unknown. Adjacent events alone cannot establish data or control flow.
2. Replay tasks A and B. Remove version or loading evidence. Retain the detours without claiming a shared defect. Add a broken script counterexample and an external failure. Verify competing explanations, regrouping in a new run and access to historical references.
3. Verify denominators with 12 comparable tasks, 6 detours, 2 attributable cases and additional unknown cases. Add ten retries and a correction to one task. Deduplicate tasks, intervals and usage independently.
4. Replay fixed inputs and outputs within the same scope. Verify references, grouping, deduplication and order. Changed scope or versions produce a new report. Preserve old reports on cancellation. Reject cross-run cursors.
5. Use explicit expectations and outcomes to test static, behavioral and combined diagnosis and draft preview offline. Replay fixed model responses for a symptom absent from prompt examples. Check evidence, deduplication and invalid references. Static checks must start no model or trial. Verify text fidelity, queries without rescans, no automatic Case saves or workspace writes and no closure of behavioral issues by static rechecks.
6. Independently label and freeze a held-out set. Run both arms with the same model. Report all five metrics and review incorrect attributions. Fixed-response replay alone cannot establish model quality.

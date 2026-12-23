# Decision Note: Use built-in repair operators for Harness² proposals and keep deterministic repairs in Rules

[中文](2026-12-21-repair-operators.md) | English

Status: proposed

## Problem

When an Agent skips verification after an edit, we can add verification instructions or check test results before accepting completion. These changes need different permissions, assets and regression cases. A diff alone cannot show which options were available, why the proposer chose one or what survived composition.

[Rules](2026-12-14-rule-based-improvement.en.md) already binds unique repairs to findings. [Harness²](2026-12-13-harness-improvement-loop.en.md) needs testable alternatives for the same evidence. Common lookup would add an operator registration dependency to existing deterministic repairs.

## Proposal

### Hand off a diagnosis for improvement

The [product decision](../product/2026-11-20-harness-improvement.en.md#improvement) defines two entries. Static `--from` keeps its check and finding semantics. Rules verifies the rule revision, evidence and unique repair, registers a candidate and requests a [Diagnosis](2026-12-21-diagnosis-plugin.en.md) recheck. Return `no_change` for ambiguity or failed rechecks. Do not consult operators, run models or start trials.

Use the proposed `--from-issue` for behavioral issues. Preserve the existing [CLI](../../../../plugins/interfaces/cli/src/commands/task-cli.ts) parser for static `--from` references. The new entry reuses [Improvement](2026-12-14-improvement-contract.en.md) as follows.

1. Obtain project, goal, permitted edit scope and mode from the caller. Read the original issue through the public Diagnosis service. Check project, source permissions, evidence locations and historical versions. Stop for invalid references, other projects, missing behavioral evidence or unauthorized input. Never fall back to the latest record.
2. Supply the proposer with run and issue references, relevant diagnoses and flaws, representative steps, counterexamples, historical anchors, expected and protected behavior and acceptance evidence. Provide minimal redacted excerpts. References grant no authority. Reassess applicability when files change. Never reuse stale edit locations.
3. Suggest can propose a testable hypothesis for a supported symptom. Explain limits when no editable target exists. Quick and Full also require a frozen Case and comparable baseline. Executors receive task materials without diagnostic answers, recovery commands or reviewer labels. Mark results unverified when the baseline fails to reproduce.
4. The proposed `diagnose draft` uses verified facts for a local preview in Diagnosis. Leave missing inputs blank. Existing [case draft](../../../../plugins/evaluation/src/services/case-draft.ts) requires a model and cannot be an implicit fallback. Saving a Case, running trials, applying and undoing use their existing commands and permissions.

### Reuse upstream operators

Ship a TypeScript definition with Harness². Use identifiers, target defects, intended effects and regression risks from the [HarnessFix registry](../../REFERENCES.md). The table describes possible targets. Verify implementation, permissions and independent acceptance evidence per request. Upstream paths, thresholds and permissions do not carry over.

| Upstream operators | Workspace targets and limits |
|---|---|
| `prompt`, `targeted_verification_prompt`, `protocol` | Authorized instructions, Skills and delivery processes. Verify the intended change without adding work to unrelated tasks |
| `context`, `bounded_tool_search`, `large_observation_guardrail` | Controllable context sources, retrieval scripts and tool outputs. Check for lost evidence. Report inaccessible host compression logic |
| `tool_affordance`, `parser`, `orchestration` | Workspace tools, parsers and scheduling logic. Report host-only mechanisms without editing them |
| `guardrail`, `artifact_hygiene_guardrail`, `state` | Authorized Hooks, scripts and state protections. Verify normal paths and unrelated state |
| `verification`, `final_output_validator`, `completion_effect_guard`, `gate` | Project tests, delivery checks and completion conditions. Never change independent scoring to obtain a pass |
| `instrumentation` | Authorized observation points. Check collection scope and privacy. Better visibility alone cannot prove task gains |
| `memory` | Consult permitted attempts and reflections. Retain existing Lesson confirmation for durable knowledge. No automatic writes |

### Selection, validation and replay

Select by mechanism, evidence and editable target. Defect classes and [ETCLOVG](2026-12-21-etclovg.en.md) assist retrieval. Allow compatible combinations and independent proposals. INV owns process and tools. DOM owns practitioner knowledge. Keep the baseline when no change applies.

For skipped tests, INV can use `targeted_verification_prompt` to clarify guidance. If clear instructions have repeatedly been ignored and the delivery script is editable, consider `gate` to check the report against the revision. Test stale reports and valid read-only tasks for false acceptance and rejection. Exclude script changes when only instructions are editable.

Use the existing Proposal and Attempt to record issue and flaw references, selected operator IDs, rationale, intended behavior and verification expectations. Explain independent proposals. Reuse program version, proposal input and response references, candidate diff and trial evidence. Omit a separate operator version, service and snapshot. Mark missing history unrecorded instead of inferring it from current definitions.

Before registration, Improvement checks references, full diff, edit scope and preservation requirements. In Full, reference only retained edits in the composition, record exclusions and run the composition independently. When reusing permitted failed attempts, include failure conditions and counterexamples. Reading results requires no model. Use independent comparisons and regression tests to measure gains. Do not count combined gains for each operator.

## Alternatives considered

Mandatory operator selection can exclude useful changes. Separate RepairSpec records, operator snapshots and approvals would duplicate proposal, exploration and revision responsibilities. Shipping definitions with the program is simpler but changes require a release. Exact replay depends on access to the original version and authorized materials.

## Acceptance criteria

1. For one broken reference, supply one possible target and then two. Rules delivers only a unique repair that passes recheck. Keep evidence of failed rechecks. Removing Harness² leaves results unchanged.
2. Start Suggest from a saved issue. Reject cross-project, expired, mixed static and unauthorized references. Allow evidence-backed independent proposals. Quick and Full must never substitute history for a missing Case.
3. Test the example with permission to edit instructions only, permission to edit both assets and incomplete trace coverage. Check candidates, exclusions and counterexamples. Suggest gives no behavioral verdict. Quick does not compose.
4. In Full, keep the origin, adopt a candidate and merge selected edits in separate runs. Check origins against diffs. Require trial evidence for each composition. Never assign the full gain to each operator.
5. Replay proposals with the original program, fixed inputs and responses. Compare diffs, selection and references. Report missing versions without blocking historical reads. Never rerun or charge automatically.

# Decision note: Static Harness inspection and rule plugins

[中文](2026-12-09-harness-rule-catalog.md) | English

Status: proposed

## Problem

A check often requires cross-file references, host versions, or session observations. If each rule discovers files, reads configuration, and starts the host on its own, rules collect the same evidence repeatedly, and tests and rechecks struggle to reproduce identical conditions. [Basic workspace Harness checks](../product/2026-12-09-workspace-harness-checks.en.md) owns the initial checks, while this proposal defines the supporting domain objects and execution model.

## Proposal

Under the [Inspection decision](2026-12-13-inspection.en.md), Inspection checks authorized Harness versions through `inspection.inspect` and rechecks them through `inspection.recheck`. Static inspection is read-only. It calls no model, runs no task, and triggers no project scripts or hooks. Use evaluation when actual behavior or task outcomes need verification.

### Two core objects and one inspection record

| Concept | Contents | Purpose |
|---|---|---|
| Rule | Stable ID, revision, applicability, required facts, and deterministic logic. | Receives only the facts required for its subject. A rule cannot access files directly, start a host, run commands, or invoke other rules. |
| Finding | Rule reference, subject, status, location, evidence, impact, and optional recommendation. | Each rule assesses each subject independently. Record any evidence gaps. |
| InspectionResult | Target version, scope, rule revisions, fact fingerprints, coverage, and all findings for one inspection. | Inspection stores the full immutable record locally. An `InspectionResultRef` identifies one inspection. A `FindingRef` identifies a specific finding within that result. |

A Finding has one of four states, `passed`, `issue`, `unconfirmed`, or `not_applicable`. Severity (`error`, `warning`, or `info`) describes the impact of an individual finding. As in harness-eval, distinguish effect, validation maturity, and evaluation scope. Maturity applies to a rule revision and its qualified hosts and scope. The caller decides which results block further operations for its purpose.

Inspection uses the [Harness, its assets, and their relationships](2026-12-13-harness-assets.en.md) as subjects. An instruction entry requirement applies to the whole Harness, a metadata requirement to a Skill, and a script reference requirement to a relationship. Even when the target script is missing, the source hook and reference location in the configuration identify the subject. Host scope, source, and a stable locator determine identity. Line numbers serve only for display.

### How inspectors provide rules

[Runtime](2026-12-13-cordis-host-plugins.en.md) uses Cordis to load Inspector plugins on demand. Each Inspector provides a read-only collection of TypeScript rules. For example, the hooks plugin provides `hook.definition` and `hook.target`. Inspection indexes the assembled rules by stable ID and reports duplicate IDs before inspection. The assembly fingerprint includes plugin behavior revisions. The inspection result records the actual rule revisions used.

General rules use the host's HarnessSurface to interpret layout, format, precedence, and loading conditions. For example, `instruction.entry` checks the target host's entry requirements and the actual discovery scope. Report a missing entry only when it is explicitly required and confirmed absent. A host can supply an additional Inspector for host-specific constraints. Rules can be tested without Cordis.

### Resolve, inspect, and report

1. **Resolve.** Workspace identifies the workspace, working directory, host, and host version. Include the task or operation when relevant. To inspect an unapplied revision, reconstruct the complete candidate from the original snapshot and exact revision in isolation from the real workspace. Inspection identifies required facts by scope and selected rules. Workspace reads them through host and file adapters. Preserve provenance and distinguish configuration-based inferences from trusted host observations. Within one inspection, collect each fact once for the same source, version, and scope.
2. **Inspect.** Inspection supplies immutable facts to applicable rules for each subject. For example, `hook.target` reports an issue if the working directory is known and the script is confirmed missing. An unresolved variable or unreadable directory yields an unconfirmed result. If an upstream configuration fails to parse, affected findings stay unconfirmed and point to the root cause.
3. **Report.** Persist the InspectionResult before returning a summary and queryable references under the [inspection output contract](2026-12-10-check-output-contract.en.md). Group common causes for display and retain evidence for each occurrence. Report coverage gaps separately. Indicate whether inspection finished even when no issues were found.

### Repairs, rechecks, and evaluation

- **Deterministic repair.** Only when evidence supports a unique repair to project files can the caller submit the recommendation to `Workspace.changes` as a revision. Writing requires user review and approval. Otherwise retain the recommendation and evidence.
- **Recheck.** Collect fresh facts and create a new record. Match the original host, directory, rule revision, and subject even after a reference value or line number changes. Distinguish resolved, persistent, new, removed, and unmatched items. Report scope or rule revision changes separately. Such changes alone cannot establish a repair.
- **Pretrial inspection.** [Evaluation](2026-12-13-evaluation-model.en.md) can specify required rules and revisions in a plan and receive evidence for the original or candidate that the caller has verified through Inspection. Stop affected trials if a required prerequisite fails or cannot be verified. Advisory findings allow execution. A pass establishes only the checked prerequisites. Actual activation and output quality still need independent evidence.
- **Improvement.** [Improvement](2026-12-13-harness-improvement-loop.en.md) can cite findings and evidence in a testable hypothesis. Register, inspect, run, and evaluate changes that require behavioral verification before selection. Neither Inspection nor Workspace can initiate exploration or evaluation.

## Alternatives considered

- **Register each rule as a plugin.** Individual loading adds registration and lifecycle overhead. Putting all rules in Workspace makes host-specific rules harder to replace. Group rules by Inspector and use the index only for lookup.
- **Let rules collect their own evidence.** Separate reads duplicate work and make verdicts harder to reproduce. Drawing on ESLint rules and diagnostics and the Specification pattern for applicability, collect facts centrally and preserve the unconfirmed state. Start with built-in rules shipped with the product. Revisit specialized scheduling and declarative configuration when real cases require them.

## Acceptance criteria

- Use one `workflow.entry` rule to cover an existing target script, a confirmed missing script, an unconfirmed package directory, and an inapplicable scope. The same facts and rule version yield the same result. Rule tests supply facts only.
- Have two rules in one check use the same script inventory with provenance. Verify that the adapter collects it once. Verify with fixtures that confirmed absence and unavailable evidence yield different results.
- Use a broken release verification entry to exercise location, repair review, and recheck with fresh facts. Cover file changes before application and changes to the rule version or scope.
- Check multiple hooks with the same rule, including a broken reference and a dynamic target. Verify that subjects can return issue and unconfirmed independently. After changing a reference or inserting an unrelated line, verify that recheck can still locate the original subject.
- Reuse general rules on two hosts and add a host-specific rule on one. Reject duplicate IDs before inspection. Verify that inspection works without an executor and runs no models, scripts, or hooks.
- Inspect an unapplied revision whose hook references a missing script while the original has a valid reference. Verify that each result identifies the correct version and the real workspace stays unchanged. A failed prerequisite blocks only the affected trial.
- Simulate an unreadable discovery scope with no confirmed issues. Verify that the summary reports coverage gaps and references resolve to full evidence. Use one finding to exercise a deterministic repair and a proposal requiring task verification. Confirm that writes need separate approval and static results cannot replace a task comparison.

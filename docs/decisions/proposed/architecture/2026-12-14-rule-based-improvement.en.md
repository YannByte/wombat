# Decision Note: static checks and rule-based improvement

[中文](2026-12-14-rule-based-improvement.md) | English

Status: proposed

## Problem

When a Hook reference breaks, users may want an explanation or a proposed repair. Harness² also needs to recheck candidates. All three paths need the same rules and evidence. Only an improvement run needs to manage attempts, budgets and recovery.

Workspace can identify the script a Hook references and whether its path is readable. Whether a missing script is an issue depends on the check scope, Agent semantics and rule revision. Actual activation and task completion require execution evidence. Giving Workspace both asset management and check results ties rule changes, check records and rechecks to the asset service.

## Proposal

The later [Diagnosis plugin decision](2026-12-21-diagnosis-plugin.en.md) supersedes the three-plugin limit and original check ownership. Diagnosis owns static rules, records and rechecks. Rules retains the deterministic repair method. Verdict criteria and repair safeguards still apply.

Under the [core plugin boundaries](2026-12-13-core-plugins.en.md), Diagnosis owns [basic checks](../product/2026-11-20-harness-improvement.en.md#static-checks). Rules and Harness² each implement [Improver](2026-12-14-improvement-contract.en.md). Both interfaces request deterministic repairs through Improvement. Rules uses only limited operations for finding verification, revision registration and rechecks. It needs no model, host handoff or trial.

### How callers use the same rules

| Request | Call path | Records |
|---|---|---|
| Check or recheck | The entry asks Diagnosis to check authorized Workspace facts directly. Run no models, project commands or Hooks | Diagnosis stores a CheckResult and its Findings. No Exploration, Attempt or Trial is needed |
| Improve by rule | Improvement selects Rules as the Improver and supplies the target and authorized findings. Inspect first if necessary | Improvement records one Attempt per repair with links to findings, revision and recheck evidence. Delivery selection is optional |
| Improve with Harness² | Improvement selects Harness² and can let it request checks or rechecks | Attempts cite check results. Harness² chooses the next step within the same exploration |
| Read history | Load only the result reader of Diagnosis and the corresponding storage port | Return the original records without collecting facts or running rules again |

[Cordis](2026-12-13-cordis-host-plugins.en.md) loads Diagnosis on demand. Calling `check`, `read` or `recheck` selects no improvement method. When an improvement starts, Improvement binds one Improver and calls `improve(context)`. The method receives only the authorized operations for this call and has no dependency on the Improvement instance.

### Subjects and evidence

| Concept | Contents | Purpose |
|---|---|---|
| Rule | Stable ID, revision, applicability, required facts, and deterministic logic. | Receives only the facts required for its subject. A rule cannot access files directly, start an Agent, run commands, or invoke other rules. |
| Finding | Rule reference, subject, status, location, evidence, impact, and optional recommendation. | Each rule assesses each subject independently. Record any evidence gaps. |
| CheckResult | Target version, scope, rule revisions, fact fingerprints, coverage, and all findings for one check. | Diagnosis stores the full immutable record locally. A `CheckResultRef` identifies one check. A `FindingRef` identifies a specific finding within that result. |

A Finding has one of four states, `passed`, `issue`, `unconfirmed`, or `not_applicable`. Severity (`error`, `warning`, or `info`) describes the impact of an individual finding. As in harness-eval, distinguish effect, validation maturity, and evaluation scope. Maturity applies to a rule revision and its qualified Agents and scope. The caller decides which results block further operations for its purpose.

Diagnosis uses the [Harness, its assets, and their relationships](2026-12-13-harness-assets.en.md) as subjects. An instruction entry requirement applies to the whole Harness, a metadata requirement to a Skill, and a script reference requirement to a relationship. Even when the target script is missing, the source hook and reference location in the configuration identify the subject. Agent scope, source, and a stable locator determine identity. Line numbers serve only for display.

### How Diagnosis organizes checks

Diagnosis groups read-only TypeScript rules by subject. For example, the Hook group contains `hook.definition` and `hook.target`. An internal index uses stable IDs. Reject duplicate IDs before checking. Include the plugin behavior version in the binding fingerprint and record applied rule versions in the result. Groups need no separate registration.

The [corresponding Agent plugin](2026-12-19-agent-static-checks.en.md) interprets native layouts, formats, precedence and loading conditions. Common rules read HarnessSurface facts through Workspace. Report `instruction.entry` only for an explicitly required entry that is confirmed missing. Versioned facts from each Agent describe product constraints. Rules can be tested without Cordis.

The Agent plugin parses native formats and precedence. It reports selected instructions, equivalent entries, byte limits, Hook registration and trust, permission decisions and sources. Diagnosis compares these facts with task requirements and supplies rule IDs, reasons and optional repairs. A denial blocks a required operation and satisfies a prohibition. Missing trusted observations remain unknown. A rule group can change independently of the Agent plugin.

### Resolve, inspect, and report

The target Agent and explicitly selected entries define the scan scope. Check that local references exist and follow materials that an explicit workflow step depends on. For ordinary reading links, check existence and use the purpose of the reference to decide whether to inspect the target's contents. Maintain path boundaries, cycle detection, deduplication, and explicit records of unreadable inputs. Remove the fixed document and finding counts for the entire check. Report coverage gaps separately. An empty result excerpt still requires checking scan completion and the totals in the full record.

1. **Resolve.** Workspace identifies the workspace, working directory, Agent, and Agent version. Include the task or operation when relevant. To inspect an unapplied revision, reconstruct the complete candidate from the original snapshot and exact revision in isolation from the real workspace. Diagnosis identifies required facts by scope and selected rules. Workspace reads them through Agent and file adapters. Preserve provenance and distinguish configuration-based inferences from trusted Agent observations. Within one check, collect each fact once for the same source, version, and scope.
2. **Inspect.** Diagnosis supplies immutable facts to applicable rules for each subject. For example, `hook.target` reports an issue if the working directory is known and the script is confirmed missing. An unresolved variable or unreadable directory yields an unconfirmed result. If an upstream configuration fails to parse, affected findings stay unconfirmed and point to the root cause.
3. **Save.** Diagnosis commits the immutable result with its scope, rules and supporting facts through its own [storage port](2026-12-13-workspace-storage.en.md). Return references only after commit. Checks require no evaluation plan.

### Queries and rechecks

Check previously stopped traversal at 96 Markdown documents and cut off results at 180 findings. A check of the Wombat repository hit both limits, leaving returned findings unable to show whether the remaining documents had been inspected. Meanwhile, the CLI enforces a hard 2 MiB JSON output limit, and even results within that transport limit can consume a large share of an agent's context. Scan completion, stdout display size, and access to full evidence therefore need separate signals.

Diagnosis stores the complete result and returns a bounded summary to the Agent. Include scope, coverage gaps, status totals, and priority findings. Each preview retains the problem, location, `FindingRef`, and a repair entry when available. Show coverage gaps and confirmed issues first, followed by unconfirmed items that affect the conclusion. Count passes by default. Group references to the same missing target for display while keeping evidence for each source available separately.

| Service operation | Result and boundary |
|---|---|
| `diagnosis.check` | Save the result for the selected scope. Return a summary, a `CheckResultRef`, the full report location, and the number of findings returned. |
| `diagnosis.findings` | Query by path, rule, or status using a `CheckResultRef`, or retrieve one finding's evidence using a `FindingRef`. Check workspace, authorization, and record ownership. Apply an output budget and report matched and returned counts. Read the original record without rescanning or paging. |
| `diagnosis.static-recheck` | Collect fresh facts for the referenced result or finding. Create a separate result that references the original. A full recheck summarizes new, resolved, persistent, and unmatched findings. Findings present only in the full report remain eligible for recheck. |

Keep 2 MiB as the CLI transport limit. Set a much smaller default UTF-8 byte budget for agents and calibrate it using output sizes and task outcomes on real repositories. Validate the serialized byte size while preserving valid JSON, coverage status, counts, and the report reference. The response can shorten finding or evidence previews and show the number returned. Complete evidence remains available by query or in the report.

Accept only typed references from the current contract. Report unsupported records and preserve their files. Do not alias, convert, migrate or rescan.

**Recheck.** Collect fresh facts and create a new record. Match the original Agent, directory, rule revision, and subject even after a reference value or line number changes. Distinguish resolved, persistent, new, removed, and unmatched items. Report scope or rule revision changes separately. Such changes alone cannot establish a repair.

### From a finding to a revision

Suppose a check confirms that a Hook script is missing. If the workspace identifies a single verifiable replacement path, Rules proposes a minimal diff, requests revision registration from Workspace through the improvement context and requests a Diagnosis recheck on an isolated copy. Report gaps if several paths are possible, a directory is unreadable or access is insufficient. Do not guess. Link every source finding when one repair addresses several findings.

A recheck verifies only the static conditions in scope. Evaluation runs separate trials to verify actual Hook activation or task quality gains. Rules cannot approve its own writes. Workspace requires a reviewed version and separate authorization for apply and undo.

### Static prerequisites for evaluation

Diagnosis and Evaluation cannot call each other. If the evaluation plan requires static prerequisites, the trusted entry for standalone evaluation or Improvement for exploration asks Diagnosis to verify the references. The caller supplies read-only evidence valid for that invocation to Evaluation. Evaluation checks the target snapshot, Agent and scope, rule revisions, fact fingerprints and coverage. An external pass flag cannot serve as evidence. Verify again on resume. Failed, stale or unverifiable prerequisites block only affected trials. Omit Diagnosis when the plan requires no checks.

Improvement reads authorized findings through FindingRef and obtains task evidence from Evaluation. Static rechecks establish only whether the original issue was resolved. Task quality claims still require comparison and selection. Findings can support lessons. Workspace retains lesson confirmation.

## Alternatives considered

A separate plugin could run checks independently but would require coordination across plugins for rule revisions, findings and repairs. A method alone would require an exploration even to check a configuration. The original design made Rules the sole owner and required bindings to distinguish read access from improvement permissions.

Putting checks in Workspace ties asset access to rule selection and rechecks. Putting them in Evaluation ties checks to trial lifecycles. Keeping them separate makes the caller responsible for verifying and passing prerequisites.

Registering a plugin per rule adds lifecycle work. Collecting facts per rule repeats reads and makes findings harder to reproduce. Ship built-in rules grouped by subject and collect facts once.

Large reports can exhaust Agent context even with a higher transport limit. Paths alone or paging make specific evidence difficult to locate. Return a bounded summary and support queries by reference.

## Acceptance criteria

### Methods and authorization

1. Inspect and recheck without an improvement service, model, executor or project write access. Read old results without the rule implementations or target Agent.
2. Check the same broken Hook independently, during rule-based repair and through Harness². Identical facts and rule versions yield consistent findings. Run only the selected method and create no duplicate exploration.
3. Propose and recheck a rule-based repair without a model or trial. Resume without duplicate revision registration. Ambiguity, missing evidence or revoked authorization must prevent writes. A successful recheck cannot establish better task performance.
4. Static checks still work without Rules. Without Diagnosis, evaluations and explorations that require no static prerequisites still run. If a required check is unavailable, block the dependent operation. Never bypass the prerequisite or switch methods automatically.
5. Start improvements from a static finding, a task regression and both together. Check source references. Reject claims of higher task quality based only on a passing recheck. Boundary checks reject reverse Workspace dependencies, mutual imports between Rules and Evaluation, and direct access to another plugin's storage.

### Rules and prerequisites

- Use one `workflow.entry` rule to cover an existing target script, a confirmed missing script, an unconfirmed package directory, and an inapplicable scope. The same facts and rule version yield the same result. Rule tests supply facts only.
- Have two rules in one check use the same script inventory with provenance. Verify that the adapter collects it once. Verify with fixtures that confirmed absence and unavailable evidence yield different results.
- Use a broken release verification entry to exercise location, repair review, and recheck with fresh facts. Cover file changes before application and changes to the rule version or scope.
- Check multiple hooks with the same rule, including a broken reference and a dynamic target. Verify that subjects can return issue and unconfirmed independently. After changing a reference or inserting an unrelated line, verify that recheck can still locate the original subject.
- Reuse general rules on two Agents and add an Agent-specific rule on one. Reject duplicate IDs before checking. Verify that checking works without an executor and runs no models, scripts, or hooks.
- Inspect an unapplied revision whose hook references a missing script while the original has a valid reference. Verify that each result identifies the correct version and the real workspace stays unchanged. A failed prerequisite blocks only the affected trial.
- Simulate an unreadable discovery scope with no confirmed issues. Verify that the summary reports coverage gaps and references resolve to full evidence. Use one finding to exercise a deterministic repair and a proposal requiring task verification. Confirm that writes need separate approval and static results cannot replace a task comparison.
- Run evaluations with no static prerequisites without Diagnosis. For trials with prerequisites, reject old evidence after changing the candidate, rule version or facts. Reject forged pass flags. Advisory findings do not block trials.

### Records and output

- Check a real Wombat worktree and verify the Agent roots, explicit Skill source roots, scanned scope, and coverage gaps. In a temporary copy, introduce a broken second-level workflow reference. Verify the source line and missing path, then restore it and recheck.
- Check a fixture that exceeds the former document and finding limits and yields a report larger than 2 MiB. The CLI still returns one schema-valid UTF-8 JSON object under 2 MiB, with the default summary meeting its smaller byte budget. Reconcile the complete record, status totals, and returned count. Distinguish scope gaps from findings retained in the report.
- Query the same result by path, rule, status, and finding reference. After the worktree changes, queries still return the original record. Recheck creates a new reference and reflects the current state. Verify recheck for a finding present only in the full report. A full recheck distinguishes new, resolved, persistent, and unmatched findings.
- Simulate cancellation or a report write failure and verify a clear CLI outcome. A successful response requires a readable full record. Failure leaves committed records in the same format intact. The change service still rejects conflicting writes.
- Legacy requests, old IDs, and unsupported record formats cannot trigger fallback reads, conversion, overwrites, or implicit rescans. Reject references from another workspace and findings that do not belong to the specified result.

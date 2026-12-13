# Decision note: Make Inspection a core plugin

[中文](2026-12-13-inspection.md) | English

Status: proposed

## Problem

Workspace can identify the script a Hook references and whether its path is readable. Whether a missing script is an issue depends on the inspection scope, Agent semantics and rule revision. Actual activation and task completion require execution evidence. Giving Workspace both asset management and inspection verdicts ties rule changes, inspection records and rechecks to the asset service.

## Proposal

Inspection and Evaluation are peers. Both read public Workspace services. Inspection checks static configuration and Evaluation measures task performance. Improvement can use either source independently or both together. It still reads assets and registers candidates directly through Workspace.

This decision transfers the [internal Workspace inspection service](2026-12-09-harness-rule-catalog.en.md) and its records to Inspection. It revises [core plugin dependencies](2026-12-13-core-plugins.en.md) and [storage ownership](2026-12-13-workspace-storage.en.md). Rule semantics, [result references and output contracts](2026-12-10-check-output-contract.en.md), revision authorization and [composition by operation](2026-12-13-plugin-responsibilities.en.md) remain in force. Keep the public operations without a compatibility layer.

### From asset facts to inspection findings

The Agent plugin parses native formats and precedence. It reports selected instructions, equivalent entries, byte limits, Hook registration and trust, permission decisions and sources. The Inspector compares these facts with task requirements and supplies rule IDs, reasons and optional repairs. A denial blocks a required operation and satisfies a prohibition. Missing trusted observations remain unknown. A rule group can change independently of the Agent plugin.

1. **Set the scope.** Inspection selects the target version, Agent, directory, applicable rules and required facts. The inspection plan applies to this check only. Record its basis with the result. It needs no separate run or Evaluation Plan.
2. **Read facts.** Workspace uses the Agent plugin to resolve authorized assets, dependencies and sources. It supplies read-only facts with versions and coverage gaps. Use a complete isolated snapshot for a candidate. Distinguish missing evidence from confirmed file absence.
3. **Inspect and save.** Inspector plugins supply rule groups only. Inspection checks rule IDs, runs rules per subject, collects coverage and repair suggestions, and commits an immutable InspectionResult through its own Storage port before returning references. Reading past results requires no discovery or rules. Rechecks collect fresh evidence and preserve the original result.
4. **Act on advice.** When evidence supports a unique repair, the caller sends the suggestion and version evidence to Workspace for revision registration. Workspace independently checks the diff, authorization and write preconditions. Other findings can inform Improvement hypotheses. Inspection cannot edit targets, authorize writes or dispatch evaluations.

### Handoff to evaluation and improvement

Inspection and Evaluation cannot call each other. If the evaluation plan requires static prerequisites, the trusted entry for standalone evaluation or Improvement for exploration asks Inspection to verify the references. The caller supplies read-only evidence valid for that invocation to Evaluation. Evaluation checks the target snapshot, Agent and scope, rule revisions, fact fingerprints and coverage. An external pass flag cannot serve as evidence. Verify again on resume. Failed, stale or unverifiable prerequisites block only affected trials. Omit Inspection when the plan requires no checks.

Improvement reads authorized findings through FindingRef and obtains task evidence from Evaluation. Static rechecks establish only whether the original issue was resolved. Task quality claims still require comparison and selection. Findings can support lessons. Workspace retains lesson confirmation.

## Alternatives considered

- **Keep inspection inside Workspace.** This reuses collected facts directly but makes the asset service responsible for rule selection, recorded verdicts and rechecks. Separation requires explicit fact versions and provenance. It makes rules independently runnable and replaceable.
- **Put inspection in Evaluation.** A shared verdict entry ties read-only checks to the trial lifecycle. Keeping the services independent requires callers to verify and pass static prerequisites.

## Acceptance criteria

1. Load Workspace and its required capabilities alone to read assets. Add Inspection and Inspector to check, query and recheck without Evaluation, Improvement, executors or models. Only Inspection stores findings.
2. Use the same Hook configuration with a missing script and an unreadable directory. Report an issue for the former and an unconfirmed result for the latter. Separate revision registration, authorized application and recheck. Preserve access to the original result.
3. Run evaluations with no static prerequisites without Inspection. For trials with prerequisites, reject old evidence after changing the candidate, rule version or facts. Reject forged pass flags. Advisory findings do not block trials.
4. Start improvements from a static finding, a task regression and both together. Check source references. Reject claims of higher task quality based only on a passing recheck. Boundary checks reject reverse Workspace dependencies, mutual imports between Inspection and Evaluation, and direct access to another plugin's storage.

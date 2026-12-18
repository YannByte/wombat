# Rules instructions

Follow [the Rules decision](../../../docs/decisions/proposed/architecture/2026-12-14-rule-based-improvement.en.md).

- Own scope, rule groups, coverage, findings, suggestions and rechecks. Read versioned Workspace facts and use only Rules storage. Never invoke models, commands, Hooks or Evaluation.
- Keep check, read and recheck available without Improvement. Historical reads require no providers. Rechecks produce new records.
- As an Improver, request revision registration through the authorized context and recheck the isolated revision. Workspace owns writes.
- Bind evidence to target, scope and rule revisions. Distinguish unknown from absent. A static pass cannot establish a quality gain.

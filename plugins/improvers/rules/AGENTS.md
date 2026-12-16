# Rules instructions

Follow [plugin instructions](../../AGENTS.md) and the [Rules decision](../../../docs/decisions/proposed/architecture/2026-12-14-rule-based-improvement.en.md).

- Own scope, rule selection, coverage, findings, suggestions and rechecks. Read versioned facts through Workspace. Use only the assigned Rules storage.
- Keep rule groups inside Rules. Bind check, read and recheck independently of improvement. Keep historical reads independent of providers. A recheck creates a new record.
- Distinguish missing facts from confirmed absence. Never run models, commands or Hooks. As an Improver, request revision registration through the approved context. Leave writes to Workspace.
- Keep Evaluation independent. Return evidence bound to the target, scope and rule revisions. A static pass cannot prove task quality.

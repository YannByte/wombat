# Inspection instructions

Follow [plugin instructions](../AGENTS.md) and the [Inspection decision](../../docs/decisions/proposed/architecture/2026-12-13-inspection.en.md).

- Own scope, rule selection, coverage, findings, suggestions and rechecks. Read versioned facts through Workspace. Use only the assigned Inspection storage.
- Register rule groups through Inspector ports. Keep historical reads independent of providers. A recheck creates a new record.
- Distinguish missing facts from confirmed absence. Never run models, commands or Hooks. Leave repair registration and writes to Workspace.
- Keep Evaluation independent. Return evidence bound to the target, scope and rule revisions. A static pass cannot prove task quality.

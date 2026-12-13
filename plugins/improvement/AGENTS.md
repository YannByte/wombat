# Improvement instructions

Follow [plugin instructions](../AGENTS.md) and [improvement loop](../../docs/decisions/proposed/architecture/2026-12-13-harness-improvement-loop.en.md).

- Own Exploration, Proposal, Selection and the loop. Use public Workspace, Inspection and Evaluation ports, Runtime and the protocol. Keep writes, approvals and scoring outside the loop.
- Inject read-only sessions for isolated proposals and reflection. Bind proposals separately from trials.
- Propose, execute, evaluate. Reserve budget before dispatch. Record operation IDs, settle each child once and resume from committed references.
- Strategy suggests batches, order and proposal methods. Verify checks and preservation before selection. Verify compositions separately. Seal selection before external scoring or reflection.
- Test baseline retention, interrupted selection, duplicate submissions and time exhaustion. Keep reads independent of proposal services.
- Separate findings from task outcomes. Static fixes cannot prove quality gains.

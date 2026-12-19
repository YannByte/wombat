# Documentation Instructions

Follow [root constraints](../AGENTS.md#standing-constraints). Verify claims against source, generated contracts and observed behavior. Proposals describe intent. Historical tests and screenshots cannot establish current behavior.

## Ownership

Add a page only for a distinct task or responsibility. Parent pages orient readers and link to details.

| Subject | Owner |
|---|---|
| Standing Agent rules | Root and scoped `AGENTS.md` files (at most one directory deep) in English, exempt from pairing |
| Contributor procedures | [Development workflow](development/workflow.en.md) and task-specific Skills in `.agents/skills/` |
| Durable rationale, tradeoffs and unfinished acceptance | [Decisions](decisions/README.md). Keep pending requirements in the owning proposal. Local fixes need no record |
| Module boundaries and data flow | [Architecture](development/architecture.en.md) |
| Current behavior, limitations and user tasks | Module READMEs, technical references and [guides](guides/cli.en.md) |
| Fields and validators | TypeScript contracts and generated outputs. Explain failures, timing and ownership in source comments |
| Verification evidence | Test output, CI, PRs and scoped artifacts. Avoid parallel progress, roadmap or support ledgers |

## Editing

- Follow the [bilingual workflow](i18n/workflow.en.md) for public prose. Update both languages, review technical prose under ASD-STE100 and confirm only reviewed pairs.
- Keep release internals and private or unreviewed material out of user docs. Verify commands, defaults, errors and platform claims. State limits.
- Teach prerequisites, steps, observable results and recovery in tutorials. Organize references by topic. Split substantial mixed content.
- Use one Markdown title and one physical line per prose paragraph. Preserve code, tables and quotes. Leading HTML branding is allowed.
- Edit affected owners and links only. Preserve open requirements when removing duplicates. Change proposal status only when acceptance changes.
- [Budgets](../scripts/doc-budgets.json) count non-whitespace Unicode characters. Condense or relocate before raising limits. Justify changes, including language conversions. Preserve failure and limitation rules.
- For moves or deletions, update incoming links, bilingual records, budgets and release manifests together.

## Decisions

Use [decision maintenance](development/decision-maintenance.en.md) for format, lifecycle, supersession and consolidation.

- Search existing decisions first and refine the current owner for the same choice. For reversals, link the new decision to its predecessor and review what it replaces.
- Keep rationale, alternatives and acceptance in decisions; leave current behavior to module references and execution evidence to tests or CI. Preserve unique tradeoffs and verification gaps; partial replacement keeps both owners linked.
- Keep external citations in the [shared list](decisions/REFERENCES.md) and explain their relevance and Wombat evidence in the decision. Check rationale separately from automated validation.

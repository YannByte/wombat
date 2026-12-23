# Documentation instructions

Follow [root constraints](../AGENTS.md#standing-constraints). Verify claims against source, generated contracts and observed behavior. Proposals, old tests and screenshots cannot establish current behavior.

## Choose one owner

Add pages only for distinct tasks. Link from the parent.

| Subject | Owner |
|---|---|
| Standing rules | English `AGENTS.md` at the root or one level below. Exempt from pairing. |
| Procedures | [Workflow](development/workflow.en.md) and task-specific Skills |
| Boundaries and data flow | [Architecture](development/architecture.en.md) |
| Behavior and limits | Module READMEs, references and [guides](guides/cli.en.md) |
| Fields and validators | TypeScript contracts and generated outputs. Explain failures, timing and ownership in code comments. |
| Rationale, alternatives and pending acceptance | The owning [decision](decisions/README.md). Local fixes need no record. |
| Verification | Tests, CI, PRs and scoped artifacts. Avoid parallel status, support or roadmap pages. |

## Edit and verify

- Use [wombat-docs](../.agents/skills/wombat-docs/SKILL.md) for procedures. Limit edits to affected owners and links.
- Keep private data, release internals and unreviewed material out of user docs. Verify commands, defaults, errors and platform limits.
- Teach prerequisites, steps, results and recovery. Group reference material by topic. Split substantial mixed content.
- Follow the [bilingual workflow](i18n/workflow.en.md) for public prose. Update and review both languages. Apply ASD-STE100 to technical prose. Confirm only reviewed pairs.
- Use one title and one line per paragraph. Preserve code, tables, quotes and optional leading HTML branding.
- [Budgets](../scripts/doc-budgets.json) count non-whitespace Unicode characters. Condense or relocate first. Justify limit changes, including language conversions. Keep failure and limitation rules.
- On moves or deletions, update incoming links, pairing records, budgets and release manifests together.

## Instructions and Skills

Capture the baseline before editing. Trace one affected task and one ordinary task through the applicable instructions and references before and after the change. When Wombat is installed, compare `wombat diagnose --json` under matching conditions. Check coverage of `.agents/skills` and each affected directory using [CLI scope options](guides/cli.en.md). Report static findings separately from observed loading and behavior. Hold the task, Agent, model and conditions fixed for behavior comparisons.

## Decisions

Check existing decisions first. Follow [decision maintenance](development/decision-maintenance.en.md) for format, status and consolidation. Refine the owning decision. Link reversals to predecessors and partial replacements both ways. Preserve tradeoffs, open requirements and verification gaps. Change status only when acceptance changes.

Keep citations in [design references](decisions/REFERENCES.md). Explain relevance and Wombat evidence in the decision. Review rationale separately from automated checks.

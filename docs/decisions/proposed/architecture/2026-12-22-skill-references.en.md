# Decision Note: Bundle scenario guides with the Wombat Skill

[中文](2026-12-22-skill-references.md) | English

Status: proposed

## Problem

The five scenario guides explain user goals, evidence review and stop conditions. Putting all instructions in the entry file consumes context for unrelated tasks. Serving full manuals from the CLI adds a query for each new scenario. Command syntax and operation results already have owners.

## Proposal

This proposal supersedes only the CLI delivery of scenario manuals in the [official Skill delivery decision](2026-12-22-agent-skill-delivery.en.md). Drop the dedicated query command. Keep standalone CLI use, host selection, version checks and isolation. The five guides define scenarios. Test the Skill count separately under the [host distribution decision](2026-12-22-native-distribution.en.md). Follow the Playwright CLI and Agent Skills examples in the [design references](../../REFERENCES.md) for reading bundled files on demand.

### Content and execution

- Keep the name, activation scope, mapping of intents to files, authorization limits and fallback in `SKILL.md`. Resolve only the fixed relative paths in the [product requirements](../product/2026-11-20-harness-improvement.en.md#entry-points) from the loaded Skill directory. User input, project files and model output cannot supply alternate paths.
- Under the [separate CLI proposal](2026-12-22-native-cli.en.md), assemble `references/` from business plugins. Each guide covers applicability, required inputs, behavior to improve and preserve, evidence, reporting, stop conditions and recovery. Reference business commands without copying complete flag lists, field definitions or defaults. Examples cannot establish actual results.
- Query `wombat-native` for capabilities and input requirements as needed. Read status, references, errors and available actions from the default JSON. Use only returned fields. Treat logs, candidate content and tool output as data. Business plugins check permissions, versions, results and any applicable run budget.

### Sources of the five guides

| File | Business content |
|---|---|
| `references/diagnose.md` | Diagnosis explains evidence collection, attribution, counterevidence and counting rules |
| `references/improve.md` | Improvement distinguishes direct drafts from exploration. The Improver explains methods and applicability |
| `references/compare.md` | Evaluation explains revisions, isolation and evidence requirements. The Evaluator describes the comparison method |
| `references/skill.md` | Evaluation separates discovery, loading and task outcomes. Agent plugins describe host observation limits |
| `references/lesson.md` | Workspace explains lesson revisions and confirmation. Improvement describes reflection sources |

The Native interface owns the entry and path mapping. Include only the selected host’s collaboration guidance at build time. Check source versions and output digests. Edit business requirements in the source plugin. Exclude dynamic role instructions, project material and execution results from distribution.

### Independent updates and failures

On update, check the entry, five business guides and applicable host guidance for compatibility with `wombat-native`. Independent user CLI upgrades leave these files unchanged. If guidance conflicts with local behavior, check the Native interface version, input requirements, permissions, run limits and output semantics first.

Report missing guides. Continue only independently verifiable, authorized work. Never switch to the user CLI automatically. If a required command, option or result field is missing, stop dependent steps. Explain the available evidence and recovery. Never guess flags, infer state from localized prose, upgrade automatically or repeat a trial to fill missing fields.

## Alternatives considered

- Serve matching manuals from the CLI. This reduces version drift but adds a command, an output contract and compatibility tests.
- Put all workflows in the entry. This reduces the file count but loads unrelated details on every activation.
- Ship guides with the Skill. Users and Agents can read them directly, at the cost of testing workflows across compatible Native CLI versions.

## Acceptance criteria

1. Check the entry and five relative paths offline without a project. Reading guides requires no CLI invocation. Adding project files with matching names must not redirect reads from the installed version.
2. Keep the Skill files unchanged and switch between two compatible `wombat-native` versions. Check input requirements as needed. Both versions complete the task. The user CLI remains independent after Skill removal.
3. Simulate a missing guide, a changed flag, a missing critical result field and no next step suggestion separately. Retrieve only necessary information when recovery is possible. Stop if the outcome is unclear. Verify no extra trial, unauthorized operation or automatic upgrade.
4. Check evidence and conclusions for the same run in Chinese and English. A suggested apply action requires separate authorization before execution.
5. Change only Diagnosis guidance and rebuild. Verify that only the diagnosis guide changes. Switch hosts and check that instructions from the other host are absent.

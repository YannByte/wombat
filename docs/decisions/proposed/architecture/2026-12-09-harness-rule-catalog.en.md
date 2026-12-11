# Decision Note: Harness rule catalog domain model and execution

[中文](2026-12-09-harness-rule-catalog.md) | English

Status: proposed

## Problem

A check often requires cross-file references, host versions, or session observations. If each rule discovers files, reads configuration, and starts the host on its own, rules collect the same evidence repeatedly, and tests and rechecks struggle to reproduce identical conditions. [Basic workspace Harness checks](../product/2026-12-09-workspace-harness-checks.en.md) owns the initial checks, while this proposal defines the supporting domain objects and execution model.

## Proposal

TypeScript owns built-in rule definitions shipped with the product and deterministic evaluation. TypeScript adapters read supported host and file sources and turn observations into facts with provenance. An application service orchestrates each check. Rules read the facts they receive.

| Domain object | Responsibility |
|---|---|
| Check scope `CheckScope` | A value object that binds the workspace, working directory, target host, and version. Task-specific rules also bind the task or operation selected by the user. |
| Rule definition `RuleDefinition` | A versioned value object referenced by a stable rule ID and revision. It defines applicability, required facts, evaluation scope, effect, and validation maturity. |
| Rule catalog `RuleCatalog` | A registry that links each definition to its evaluator. It selects candidate rules by scope and exposes the facts they require. |
| Check subject `CheckSubject` | The target of a diagnosis, such as a script reference, a hook, or a group of Skills with the same ID. Its identity uses the host scope, source, and object locator. Line numbers are for display. |
| Workspace facts `WorkspaceFacts` | Immutable facts shared within a check. A rule receives the typed facts it needs for the current subject. Each fact has provenance. Static inference and host session observations are distinct. A confirmed missing target differs from an unavailable observation. |
| Rule result `RuleResult` | A value object for one rule and subject that reports pass, issue, unconfirmed, or not applicable. It carries the subject identity, rule version, evidence, location, and impact. An unconfirmed result identifies missing facts. It can include a suggested fix when the fix is clear. |
| Check record `CheckRun` | A record of the scope, rule versions, fact fingerprints, and results. It can start as a result record. Model a persisted record as an aggregate root when cross-session rechecks or historical comparisons require it. |

### Execution and recheck

1. The application service establishes `CheckScope` and selects candidate rules from `RuleCatalog`. Adapters first discover components and references. Rules select subjects from those observations.
2. The application service combines the fact requirements for those subjects. Adapters collect and normalize the remaining facts. For example, discover a command reference and resolve its package directory before reading that package's script inventory. Reuse facts from the same source and scope within a check. The default read-only path follows the limits in the product proposal.
3. TypeScript evaluates each rule against each subject using only the facts required for that subject. Each subject has its own result. One rule can report different states for different subjects. Rules do not read or write files, start hosts, or run commands. The application service combines the results.
4. After the user confirms a repair, the workspace edit flow checks the target version and applies the diff. A recheck collects fresh facts and matches results by original host, directory, rule revision, and subject. It can recheck the same configuration entry after its target value changes. If correspondence is unclear, report the subject as removed, new, or unmatched. Report changes in scope or rule revision separately.

Following the harness-eval rule model, record effect, validation maturity, and evaluation scope separately. Validation maturity applies to a rule revision and its qualified hosts and scope. Severity describes the impact of an individual finding. The caller selects gate behavior from the rules and results. A rule returns its result and evidence.

## Alternatives considered

A rule that reads files and calls the host can collect its own evidence, but repeats collection of shared facts and makes it harder to reproduce a verdict from the same evidence. Shared facts let tests supply fixture facts directly. Start with a built-in registry and a static diagnostic model inspired by ESLint rules and diagnostics, using the Specification pattern for applicability and adding provenance and an unconfirmed state to diagnostics. Evaluate rule scheduling and declarative configuration once real cases require them.

## Acceptance criteria

- Use one `workflow.entry` rule to cover an existing target script, a confirmed missing script, an unconfirmed package directory, and an inapplicable scope. The same facts and rule version yield the same result. Rule tests supply facts only.
- Have two rules in one check use the same script inventory with provenance. Verify that the adapter collects it once. Verify with fixtures that confirmed absence and unavailable evidence yield different results.
- Use a broken release verification entry to exercise location, repair review, and recheck with fresh facts. Cover file changes before application and changes to the rule version or scope.
- Check multiple hooks with the same rule, including a broken reference and a dynamic target. Verify that subjects can return issue and unconfirmed independently. After changing a reference or inserting an unrelated line, verify that recheck can still locate the original subject.

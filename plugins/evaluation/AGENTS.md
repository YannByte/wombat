# Evaluation instructions

Follow [plugin instructions](../AGENTS.md) and [Evaluation model](../../docs/decisions/proposed/architecture/2026-12-13-evaluation-model.en.md).

- Depend on Workspace through public read ports, Runtime and the protocol. Keep Improvement, proposals and selection out of this package.
- Freeze inputs, versions, allowed differences, criteria, repetitions and bindings. Use the same execution and assessment rules for direct, Suite and Exploration requests.
- Preserve Trial identity across assessment retries. A rescore creates a new Assessment. A rerun creates new Trials. Verify references and evidence before reuse.
- Check missing coverage, real zeroes, paired samples, equal Case weights and recovery that resumes review without repeating execution.
- Check required static evidence from the caller against the frozen plan. Never call Inspection or accept a pass flag.
- Bind Executor only for new trials. Keep queries independent of grading. For rescoring use verified evidence and only the selected Evaluators.

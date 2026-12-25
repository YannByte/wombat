import type { EvaluationCase, EvaluationResult, EvaluationRun, SuiteResult } from '../contracts.js';
type Trial = NonNullable<EvaluationRun['candidate']>;
export function requiredEntry(c: EvaluationCase, entry: string) {
  return c.criteria?.find(
    (x) => x.kind === 'command' && x.purpose === 'improve' && x.mandatory !== false && x.command === entry,
  );
}
export function matchesEntry(c: EvaluationCase, target: { goal: string; manifest: string; entry: string }) {
  return (
    c.inputMode === 'workspace_ref' &&
    !c.provenance?.source &&
    c.prompt === target.goal &&
    c.inputs.some((i) => i.path === 'package.json' && i.sha256 === target.manifest) &&
    !!requiredEntry(c, target.entry) &&
    !!c.criteria?.some((x) => x.mandatory !== false && x.purpose === 'preserve')
  );
}
export function originalNeedsTest(item: EvaluationCase, entry: string, baseline: SuiteResult) {
  const row = baseline.rows[0],
    required = requiredEntry(item, entry);
  return (
    baseline.status === 'completed' &&
    baseline.rows.length === 1 &&
    row.caseId === item.caseId &&
    row.revision === item.revision &&
    !!row.trials?.length &&
    !!required &&
    row.criteria?.some((c) => c.criterionId === required.id && c.status === 'fail') &&
    item.criteria?.every((c) => {
      if (c.mandatory === false) return true;
      const status = row.criteria?.find((x) => x.criterionId === c.id)?.status;
      return status === 'pass' || (c.purpose !== 'preserve' && status === 'fail');
    })
  );
}

export async function assessedPair(
  item: EvaluationCase,
  review: { project: string; changeId: string; revision: string; activationVersion: number },
  evidence: Pick<Trial, 'evaluationId' | 'runId' | 'trialId'>,
  base: Trial,
  read: (evaluationId: string, runId: string) => Promise<EvaluationResult | undefined>,
) {
  const { evaluationId, runId, trialId } = evidence;
  const pair = await read(evaluationId, runId);
  if (
    !pair ||
    pair.plan.project !== review.project ||
    pair.plan.mode !== 'compare' ||
    pair.plan.changeId !== review.changeId ||
    pair.plan.revision !== review.revision ||
    pair.plan.activationVersion !== review.activationVersion ||
    pair.plan.fixture?.caseId !== item.caseId ||
    pair.plan.fixture.revision !== item.revision ||
    pair.plan.parentRun?.id !== base.runId ||
    pair.run?.runId !== runId ||
    pair.run.status !== 'completed' ||
    pair.run.candidate?.trialId !== trialId ||
    pair.run.baseline?.assessmentId !== base.assessmentId
  )
    return;
  const original = await read(base.evaluationId, base.runId);
  if (
    !original ||
    original.plan.project !== review.project ||
    original.run?.baseline?.assessmentId !== base.assessmentId
  )
    return;
  const before = original.run.trials.find((t) => t.trialId === base.trialId);
  const after = pair.run.trials.find((t) => t.trialId === trialId);
  if (!before || !after) return;
  const rows = pair.run.comparisons.map(({ criterionId, outcome }) => ({
    criterionId,
    outcome,
    before: before.criteria.find((c) => c.criterionId === criterionId)?.status ?? 'unconfirmed',
    after: after.criteria.find((c) => c.criterionId === criterionId)?.status ?? 'unconfirmed',
  }));
  return { rows, run: pair.run };
}

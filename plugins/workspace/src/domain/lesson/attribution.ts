import {
  CoreError, type Attribution, type EvaluationPlan, type EvaluationRun, type EvaluationTrial,
  type LessonRevision,
} from '@wombat/protocol/contracts';
import { digest } from '@wombat/runtime';
export type Trial = Attribution['candidate'];
export type Evidence = {
  plan: EvaluationPlan; run: EvaluationRun; trial: EvaluationTrial; base?: EvaluationTrial;
  changeId: string; revision: string;
  edit: { multiple?:boolean; target: string; project: string; before: string | null; after: string; parents: Attribution['parents'];
    phase?: string; guards: { path: string; sha256: string | null }[] };
};
export type Impact = Attribution['observations'][number]['effect'];

export function delta(before: string | null, after: string) {
  const original = before === null ? [] : before.split(/\r?\n/);
  const changed = after.split(/\r?\n/);
  let first = 0, end = 0;
  while (first < original.length && original[first] === changed[first]) first++;
  while (end < Math.min(original.length, changed.length) - first &&
    original.at(-1 - end) === changed.at(-1 - end)) end++;
  const removed = original.slice(first, original.length - end).filter(line => line.trim());
  const added = changed.slice(first, changed.length - end).map((content, index) => ({
    line: first + index + 1, content, sha256: digest(content),
  })).filter(item => item.content.trim());
  return { added, removed };
}

function observed(before?: string, after?: string): Impact {
  if ((before !== 'pass' && before !== 'fail') || (after !== 'pass' && after !== 'fail')) return 'unattributed';
  if (before === after) return 'unchanged';
  return after === 'pass' ? 'helpful' : 'harmful';
}

export function attribute(evidence: Evidence, feedback?: string): Attribution {
  const { plan, run, trial, base, changeId, revision, edit } = evidence;
  if (plan.project !== edit.project || plan.target !== edit.target || !run.candidate) {
    throw new CoreError('INVALID_RECORD', 'The recorded revision does not match the trial.');
  }
  const observations = trial.criteria.map(after => {
    const before = base?.criteria.find(item => item.criterionId === after.criterionId);
    return { criterionId: after.criterionId, before, after, effect: observed(before?.status, after.status) };
  });
  const { added, removed } = delta(edit.before, edit.after);
  // Without an ablation, even a winning multi-edit version supports only a joint observation.
  const isolated = !edit.multiple && !!base && added.length === 1 && removed.length <= 1 && edit.parents.length < 2;
  const effects = new Set(observations.filter(item=>item.after.mandatory!==false).map(item => item.effect));
  let effect: Impact = 'unattributed';
  if (isolated && observations.length === plan.criteria.length && !effects.has('unattributed')) {
    if (effects.has('harmful')) effect = 'harmful';
    else effect = effects.has('helpful') ? 'helpful' : 'unchanged';
  }
  const components = added.slice(0, 64).map(({ line, sha256 }) => ({ line, sha256, effect }));
  return { changeId, revision, target: plan.target, candidate: run.candidate, baseline: run.baseline, parents: edit.parents,
    beforeSha256: edit.before === null ? null : digest(edit.before), afterSha256: digest(edit.after),
    observations, components, isolated, feedback,
    reason: !base ? 'NO_BASELINE' : added.length > 64 ? 'COMPONENTS_TRUNCATED' : !isolated ? 'NO_ISOLATED_EFFECT' :
      effect === 'unattributed' ? 'INCOMPLETE_EVIDENCE' : undefined };
}

export function supportedComponent(evidence: Evidence, criterionId: string): LessonRevision['component'] {
  const analysis = attribute(evidence);
  if (!analysis.isolated || analysis.components[0].effect !== 'helpful' ||
      !evidence.run.comparisons.some(item => item.mandatory!==false && item.criterionId === criterionId && item.outcome === 'improved') ||
      evidence.trial.criteria.some(item => item.mandatory!==false && item.status !== 'pass')) return;
  const { line, sha256 } = analysis.components[0];
  return { changeId: analysis.changeId, revision: analysis.revision, path: analysis.target, line, sha256 };
}

import { compare } from './judgement.js';
import { invalid, readEvaluation, replan, type TrialReference } from './records.js';
import { baselineKey, referencedBaseline } from './task-plan.js';
import { artifactsIntact } from './task-files.js';

export function trialEvidence(reference: TrialReference) {
  const { plan, runs } = readEvaluation(reference.evaluationId);
  const run = runs.find(item => item.runId === reference.runId);
  const trial = run?.trials.filter(item => item.specId === 'candidate').at(-1);
  if (!plan.changeId || !plan.revision || run?.status !== 'completed' || trial?.status !== 'completed' ||
      trial.trialId !== reference.trialId || run.candidate?.trialId !== trial.trialId ||
      !artifactsIntact(trial.trialId, trial.artifacts)) throw invalid('Select a completed candidate trial with intact evidence.');
  const base = plan.baseline ? referencedBaseline(plan) : run.trials.find(item => item.trialId === run.baseline?.trialId);
  if (plan.mode === 'compare' && (!base || base.status !== 'completed' || !artifactsIntact(base.trialId, base.artifacts))) throw replan();
  return { plan, run, trial, base, changeId: plan.changeId, revision: plan.revision };
}

// Only the explicit holdout contrast may vary the locked lessons. It cannot substitute for an execution baseline.
export function contrastTrials(control: TrialReference, treatment: TrialReference) {
  const left = trialEvidence(control), right = trialEvidence(treatment);
  if (control.trialId === treatment.trialId || baselineKey(left.plan, false) !== baselineKey(right.plan, false) ||
      JSON.stringify(left.plan.source) !== JSON.stringify(right.plan.source)) {
    throw invalid('A holdout needs two distinct trials with matching task, source, host and rules.');
  }
  const comparisons = compare(right.plan.criteria, { ref: control, trial: left.trial }, { ref: treatment, trial: right.trial });
  return { left, right, comparisons };
}

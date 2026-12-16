import {fingerprint} from '@wombat/runtime';
import type {EvaluationStorage} from '../storage.js';
import { assessedTrial,sameAssessment } from './assessment.js';
import { compare, comparableProfiles } from './judgement.js';
import { invalid, readEvaluation, replan, type TrialReference } from './records.js';
import { baselineKey, referencedBaseline } from './task-plan.js';
import { artifactsIntact } from './task-files.js';

// Probes are execution evidence. They carry no grade or semantic comparison.
export function probeEvidence(transaction:EvaluationStorage,reference:Omit<TrialReference,'assessmentId'>,baseline:TrialReference) {
  const {plan,runs}=readEvaluation(transaction,reference.evaluationId);
  const parent=readEvaluation(transaction,baseline.evaluationId).plan;
  const run=runs.find(item=>item.runId===reference.runId);
  const control=plan.mode==='baseline';
  const trial=run?.trials.filter(t=>t.specId===(control?'baseline':'candidate')).at(-1);
  if (!plan.probeOnly || plan.parentRun?.kind!=='exploration' || plan.parentRun.id!==baseline.runId ||
      plan.project!==parent.project || baselineKey(plan)!==baselineKey(parent) ||
      !control && (!sameAssessment(plan.baseline,baseline) || !sameAssessment(run?.baseline,baseline)) ||
      run?.status!=='completed' || trial?.status!=='completed' || !run.probe ||
      trial.trialId!==reference.trialId || fingerprint(run.probe.reference)!==fingerprint(reference) ||
      run.probe.sha256!==fingerprint({reference,snapshot:plan.snapshotSha256,trial}) ||
      !artifactsIntact(transaction.files,trial)) throw invalid('Select intact probe evidence from this exploration.');
  const base=referencedBaseline(transaction,control?{...parent,baseline}:plan);
  if (!base || !comparableProfiles(base.actual,trial.actual)) throw invalid('Execution conditions changed.');
  return {plan,run,trial,base,changeId:plan.changeId,revision:plan.revision};
}

export function trialEvidence(transaction: EvaluationStorage, reference: TrialReference) {
  const { plan, runs } = readEvaluation(transaction, reference.evaluationId);
  const run = runs.find(item => item.runId === reference.runId);
  const trial = run?.trials.filter(item => item.specId === 'candidate').at(-1);
  if (!plan.changeId || !plan.revision || run?.status !== 'completed' || trial?.status !== 'completed' ||
      trial.trialId !== reference.trialId || run.candidate?.trialId !== trial.trialId ||
      !artifactsIntact(transaction.files, trial)) throw invalid('Select a completed candidate trial with intact evidence.');
  const base = plan.baseline ? referencedBaseline(transaction, plan) : run.trials.find(item => item.trialId === run.baseline?.trialId);
  if (plan.mode === 'compare' && (!base || base.status !== 'completed' || !artifactsIntact(transaction.files, base))) throw replan();
  const assessed=assessedTrial(transaction, plan,run,trial,reference);
  if (base && !plan.baseline && run.baseline) assessedTrial(transaction, plan,run,base,run.baseline);
  const comparisons=!plan.probeOnly && base && run.baseline ? compare(plan.criteria,{ref:run.baseline,trial:base},{ref:reference,trial:assessed}):[];
  const {lease,...observed}=run;
  return { plan, run:{...observed,comparisons,candidate:reference}, trial:assessed, base, changeId: plan.changeId, revision: plan.revision };
}

// Only the explicit holdout contrast may vary the locked lessons. It cannot substitute for an execution baseline.
export function contrastTrials(transaction: EvaluationStorage, control: TrialReference, treatment: TrialReference) {
  const left = trialEvidence(transaction, control), right = trialEvidence(transaction, treatment);
  if (control.trialId === treatment.trialId || baselineKey(left.plan, false) !== baselineKey(right.plan, false) ||
      JSON.stringify(left.plan.source) !== JSON.stringify(right.plan.source)) {
    throw invalid('A holdout needs two distinct trials with matching task, source, agent and rules.');
  }
  const comparisons = compare(right.plan.criteria, { ref: control, trial: left.trial }, { ref: treatment, trial: right.trial });
  return { left, right, comparisons };
}

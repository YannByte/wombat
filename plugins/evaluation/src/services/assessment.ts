import { isAssessmentResult } from '@wombat/protocol/records';
import type {EvaluationStorage} from '../storage.js';
import {
  CoreError, type AssessmentResult, type EvaluationPlan, type EvaluationRun, type EvaluationTrial,
} from '@wombat/protocol/contracts';
import { digest, storageError } from '@wombat/runtime';
import { artifactsIntact } from './task-files.js';
import { conflict, type TrialReference } from './records.js';

type Facts=Omit<AssessmentResult,'reference'|'comparisons'>;
const hash=(value:unknown)=>digest(JSON.stringify(value));

function facts(plan:EvaluationPlan,run:EvaluationRun,trial:EvaluationTrial):Facts {
  const {criteria,attempts,...evidence}=trial;
  return {kind:'assessment',origin:'original',scoringSha256:plan.scoringSha256,createdAt:trial.finishedAt??trial.startedAt,
    evidenceSha256:hash([plan.evaluationId,run.runId,plan.snapshotSha256,evidence]),
    rulesSha256:hash([plan.scoringSha256,plan.reviewPolicy,plan.criteria,plan.criteria.some(c=>c.kind==='content')?[plan.reviewerAgent??plan.agent,plan.reviewerBinding]:null]),
    reviewer:attempts?.length?plan.reviewerModel??plan.model:undefined,criteria,attempts};
}

export function sealAssessment(plan:EvaluationPlan,run:EvaluationRun,trial:EvaluationTrial,
  rescore?:Pick<AssessmentResult,'previous'|'requestId'|'executionScopeSha256'|'human'|'reviewer'|'comparedWith'>):AssessmentResult {
  const details=facts(plan,run,trial);
  if (rescore) Object.assign(details,rescore,{origin:rescore.human?'human':'rescore',createdAt:new Date().toISOString()});
  const reference={evaluationId:plan.evaluationId,runId:run.runId,trialId:trial.trialId,assessmentId:hash(details)};
  return {...details,reference};
}

export function sameAssessment(a?:TrialReference,b?:TrialReference) {
  return !!a && !!b && a.evaluationId===b.evaluationId && a.runId===b.runId &&
    a.trialId===b.trialId && a.assessmentId===b.assessmentId;
}

// The first assessment is sealed in the completed run. Later assessments never rewrite that run.
export function assessmentFor(transaction: EvaluationStorage, plan:EvaluationPlan,run:EvaluationRun,trial:EvaluationTrial,ref:TrialReference):AssessmentResult {
  if (run.status!=='completed'||trial.status!=='completed'||!artifactsIntact(transaction.files, trial)||
      plan.evaluationId!==ref.evaluationId||run.runId!==ref.runId||trial.trialId!==ref.trialId)
    throw conflict('The trial or its archived evidence changed.');
  const initial=sealAssessment(plan,run,trial);
  const recorded=trial.specId==='baseline'?run.baseline:run.candidate;
  if (!sameAssessment(initial.reference,recorded)) throw storageError();
  if (sameAssessment(recorded,ref)) return initial;
  const value=transaction(transaction.files.open(plan.project),db=>db.read('assessment',ref.assessmentId)?.value);
  if (!isAssessmentResult(value)||value.kind!=='assessment'||!sameAssessment(ref,value.reference)||
      value.evidenceSha256!==initial.evidenceSha256||value.rulesSha256!==facts({...plan,scoringSha256:value.scoringSha256},run,trial).rulesSha256)
    throw new CoreError('CHANGE_UNVERIFIED','The assessment does not belong to this trial.');
  const {reference,comparisons,...content}=value;
  if (hash(content)!==reference.assessmentId || comparisons) throw storageError();
  return value;
}

export function assessedTrial(transaction: EvaluationStorage, plan:EvaluationPlan,run:EvaluationRun,trial:EvaluationTrial,ref:TrialReference,expectedScoring=plan.scoringSha256) {
  const {criteria,attempts,scoringSha256}=assessmentFor(transaction, plan,run,trial,ref);
  if (scoringSha256!==expectedScoring) throw conflict('The assessment uses different scoring rules.');
  return {...trial,criteria,attempts};
}

import {commandEvidence} from './command-evidence.js';
import {isAssessmentResult} from '@wombat/protocol/records';
import {InputPending} from '@wombat/runtime';
import {gradeTrial,judgeTrial} from './verdict.js';
import {reviewMaterials} from './review-input.js';
import type {EvaluationStorage} from '../storage.js';
import { reviewer as reviewProfile } from './model-settings.js';
import { digest, heartbeat, renew, validLease, type Lease } from '@wombat/runtime';
import { CoreError, type Command, type AssessmentResult } from '@wombat/protocol/contracts';
import { assessmentFor, sealAssessment, sameAssessment } from './assessment.js';
import { compare } from './judgement.js';
import { conflict, invalid, readEvaluation } from './records.js';
import { artifactsIntact, trialDetails } from './task-files.js';
import { referencedBaseline, verifyReviewer, type EvaluationPorts } from './task-plan.js';

type Request=Extract<Command,{action:'evaluation_assessment'|'evaluation_rescore'}>;

function selectedAssessment(transaction:EvaluationStorage,reference:Request['reference']) {
  const record=readEvaluation(transaction, reference.evaluationId);
  const {plan}=record;
  const run=record.runs.find(row=>row.runId===reference.runId);
  const trial=run?.trials.find(row=>row.trialId===reference.trialId);
  if (!run||!trial) throw invalid('Select a completed trial.');
  const original=assessmentFor(transaction, plan,run,trial,reference);
  const baseline=trial.specId==='candidate'?run.baseline:undefined;
  if (baseline && plan.baseline) referencedBaseline(transaction,plan);
  function pair(scoringSha256:string,ref=baseline) {
    if (!baseline || !ref) return;
    if (ref.evaluationId!==baseline.evaluationId || ref.runId!==baseline.runId || ref.trialId!==baseline.trialId)
      throw conflict('The comparison references a different baseline.');
    const source=readEvaluation(transaction,ref.evaluationId);
    const before=source.runs.find(r=>r.runId===ref.runId);
    const item=before?.trials.find(t=>t.trialId===ref.trialId);
    if (!before || !item || item.specId!=='baseline') throw conflict('Baseline evidence is unavailable.');
    const assessment=assessmentFor(transaction,source.plan,before,item,ref);
    if (assessment.scoringSha256!==scoringSha256) throw conflict('Both sides require the same scorer.');
    return {ref,trial:{...item,criteria:assessment.criteria,attempts:assessment.attempts}};
  }
  const output=(assessment:AssessmentResult):AssessmentResult=>{
    const before=pair(assessment.scoringSha256,assessment.comparedWith);
    return before?{...assessment,comparisons:compare(plan.criteria,before,
      {ref:assessment.reference,trial:{...trial,criteria:assessment.criteria}})}:assessment;
  };
  return {record,plan,run,trial,original,baseline,pair,output};
}

export function readAssessment(transaction:EvaluationStorage,reference:Request['reference']) {
  const {original,output}=selectedAssessment(transaction,reference);
  return output(original);
}

type ReviewPorts=Pick<EvaluationPorts,'probe'|'role'|'authorize'|'scoring'> & {
  scorer:Pick<EvaluationPorts['scorer'],'judge'|'grade'>;
};

export async function rescore(transaction:EvaluationStorage,request:Extract<Request,{action:'evaluation_rescore'}>,
    ports:ReviewPorts,signal:AbortSignal):Promise<AssessmentResult> {
  const {reference}=request;
  const {record,plan:frozen,run,trial,original,baseline,pair,output}=selectedAssessment(transaction,reference);
  const needsReview=frozen.criteria.some(rule=>rule.kind==='content');
  const scoringSha256=ports.scoring(needsReview,frozen.reviewerAgent??frozen.agent);
  const plan={...frozen,scoringSha256};
  if (!request.requestId.trim()) throw invalid('Supply a rescore request ID.');
  const ws=transaction.files.open(plan.project);
  const key=digest(JSON.stringify([plan.evaluationId,request.requestId]));
  const prior=transaction(ws,db=>db.read('rescore',key));
  const pending=prior?.value as {source:string;scoringSha256:string;assessmentId?:string;lease?:Lease;partial?:AssessmentResult;sessions:number}|undefined;
  if (prior) {
    if (pending?.source!==reference.assessmentId) throw conflict('The rescore request belongs to another assessment.');
    if (pending.assessmentId) return output(assessmentFor(transaction, frozen,run,trial,{...reference,assessmentId:pending.assessmentId}));
    if (pending.scoringSha256!==scoringSha256) throw conflict('The scoring binding changed during review.');
    if (!validLease(pending.lease)) throw new CoreError('INVALID_RECORD','Invalid rescore lease.');
    if (transaction.leases.live(plan.project,pending.lease)) throw conflict('The rescore request is in use.');
  }
  // A changed scoring implementation requires a matched pair. The derived request
  // is idempotent so a paused candidate review cannot charge for the baseline twice.
  const baseRef=baseline && scoringSha256!==frozen.scoringSha256
    ?(await rescore(transaction,{action:'evaluation_rescore',reference:baseline,
      requestId:digest(JSON.stringify(['baseline',key,scoringSha256]))},ports,signal)).reference
    :baseline;
  const base=pair(scoringSha256,baseRef)?.trial;
  const details=trialDetails(transaction.files,trial);
  const events=details?.events??trial.trace?.events??[];
  const commands=events.flatMap(event=>event.kind==='command'&&event.commandSha256?
    [{itemId:event.itemId,commandSha256:event.commandSha256,phase:event.phase,exitCode:event.exitCode}]:[]);
  const criteria=judgeTrial(ports.scorer,plan.criteria,{status:'completed',traceComplete:trial.trace?.complete??false,commands:commandEvidence(commands,details?.commands)},trial.artifacts);
  const copy:typeof trial={...trial,criteria,attempts:undefined};
  let partial=pending?.partial;
  if (partial) {
    if (!isAssessmentResult(partial)) throw conflict('Invalid grading checkpoint.');
    Object.assign(copy,{criteria:partial.criteria,attempts:partial.attempts});
    if (!sameAssessment(partial.reference,sealAssessment(plan,run,copy).reference))
      throw conflict('The grading checkpoint no longer matches the trial.');
  }
  const reviewer=needsReview?await verifyReviewer(plan,ports,signal):undefined;
  const profile=reviewProfile(plan);
  const limit=4;
  let sessions=pending?.sessions??0;
  if (!Number.isSafeInteger(sessions) || sessions<0 || sessions>limit) throw conflict('Invalid rescore budget.');
  const executionScopeSha256=reviewer?ports.authorize?.({effects:['model'],project:plan.project,operation:'evaluation.rescore',
    bindings:{models:[profile.model],sessions:limit},details:{
    request,scoringSha256,...profile,agent:plan.reviewerAgent??plan.agent,isolation:reviewer.binding.isolation,criteria:plan.criteria,baseline:baseRef,
    role:'grader',evidence:original.evidenceSha256,permissions:'read-only evidence',sessions:limit,timeoutMs:plan.runTimeoutMs,
  }}):undefined;
  const source=reference.assessmentId;
  const lease=transaction.leases.acquire(plan.project,0,plan.runTimeoutMs);
  let version=prior?.version??0;
  const save=()=>{ version=transaction(ws,db=>db.save('rescore',key,{source,scoringSha256,lease,partial,sessions},version)); };
  const reserveSession=()=>{
    if (sessions>=limit) throw new CoreError('SESSION_LIMIT','The approved rescore budget is exhausted.');
    sessions++;
    save();
  };
  const beat=heartbeat(()=>{
    if (!renew(lease)) throw conflict('The rescore lease expired.');
    save();
  });
  try {
    save();
    const timeout=AbortSignal.timeout(plan.runTimeoutMs);
    const cancel=AbortSignal.any([signal,timeout,beat.signal]);
    if (reviewer) {
      const verdict=await gradeTrial(ports.scorer,{...reviewer,...profile,reserveSession,timeoutMs:plan.trialTimeoutMs,signal:cancel},
        reviewMaterials(transaction.files,record,copy,base),copy,base,patch=>{
          Object.assign(copy,patch);
          partial=sealAssessment(plan,run,copy);
          save();
        });
      if (verdict?.pending) {
        // A handoff reserved a call but did not send a model request.
        sessions=Math.max(0,sessions-1);
        save();
        throw new InputPending();
      }
      if (verdict) Object.assign(copy,verdict.patch);
    }
    if (signal.aborted) throw new CoreError('CANCELLED','Review cancelled.');
    if (cancel.aborted || !transaction.leases.live(plan.project,lease)) throw conflict('The rescore lease expired.');
    if (!artifactsIntact(transaction.files, trial)||base&&!artifactsIntact(transaction.files, base)) throw conflict('Trial evidence changed during review.');
    const result=sealAssessment(plan,run,copy,{previous:reference,comparedWith:baseRef,requestId:request.requestId,executionScopeSha256});
    transaction(ws,db=>{
      const {assessmentId}=result.reference;
      db.save('assessment',assessmentId,result,0);
      db.save('rescore',key,{source,scoringSha256,assessmentId,sessions},version);
    });
    return output(result);
  } finally {
    beat.close();
    transaction.leases.release(lease);
  }
}

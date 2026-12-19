import { isAssessmentResult } from '@wombat/protocol/records';
import type {EvaluationStorage} from '../storage.js';
import { type EvaluationCriterionResult } from '@wombat/protocol/contracts';
import { digest } from '@wombat/runtime';
import {isUtf8} from 'node:buffer';
import { assessmentFor, sealAssessment } from './assessment.js';
import { conflict, invalid, readEvaluation, selectRun, type TrialReference } from './records.js';
import {note} from '@wombat/runtime';
import { trialArtifact } from './task-files.js';

export type HumanReview={
  reviewer:string;
  comment:string;
  scores:{id:string;status:'pass'|'fail';quote:string;reason:string}[];
};

function load(transaction: EvaluationStorage, project:string,reference:TrialReference) {
  const {plan,runs}=readEvaluation(transaction, reference.evaluationId);
  const run=runs.find(r=>r.runId===reference.runId);
  const trial=run?.trials.find(t=>t.trialId===reference.trialId);
  if (plan.project!==transaction.files.projectRoot(project)||!run||!trial) throw invalid('Select a local completed trial.');
  const original=assessmentFor(transaction, plan,run,trial,reference);
  const checks=plan.criteria.flatMap(rule=>{
    if (rule.kind!=='content') return [];
    const file=trial.artifacts.find(item=>item.path===rule.path);
    const bytes=file && trialArtifact(transaction.files, trial,file);
    if (!bytes || !isUtf8(bytes) || bytes.includes(0) || !bytes.toString().trim()) return [];
    return [{...rule,text:bytes.toString(),file:file!.storedPath}];
  });
  return {original,plan,run,trial,checks};
}

export function reviewInput(transaction: EvaluationStorage, project:string,evaluationId:string,side?:'candidate'|'baseline',runId?:string,assessmentId?:string) {
  const record=readEvaluation(transaction, evaluationId);
  if (record.plan.project!==transaction.files.projectRoot(project)) throw invalid('Select a plan in this workspace.');
  const run=selectRun(record,runId);
  const selected=side==='baseline'?run?.baseline:side==='candidate'?run?.candidate:run?.candidate??run?.baseline;
  if (!selected) throw invalid('Select an exact run and side.');
  const reference={...selected,assessmentId:assessmentId??selected.assessmentId};
  const {original,plan,checks}=load(transaction, project,reference);
  return {project:plan.project,reference,criteria:original.criteria,blindGap:run?.blind?.gap,
    checks:checks.map(({text,...rule})=>rule)};
}

// Only the interactive terminal invokes this function. No automation action
// accepts a human score, and no human judgement can supply a missing agent event.
export function saveHumanReview(transaction: EvaluationStorage, project:string,reference:TrialReference,review:HumanReview) {
  const {plan,run,trial,original,checks}=load(transaction, project,reference);
  const {reviewer,comment,scores}=review;
  if (!note(reviewer)||!note(comment)||scores.length>checks.length) throw invalid('Provide the reviewer and a review comment.');
  const changed=new Map<string,EvaluationCriterionResult>();
  for (const {id,status,quote,reason} of scores) {
    const check=checks.find(c=>c.id===id);
    if (!check || changed.has(id) || !['pass','fail'].includes(status) || !note(reason) ||
        !note(quote) || !check.text.includes(quote)) throw invalid('Use a content criterion and an exact quote from the reviewed file.');
    changed.set(id,{criterionId:id,...(plan.criteria.find(c=>c.id===id)?.mandatory===false?{mandatory:false}:{}),status,quote,reason,artifactPath:check.path,evidence:'content'});
  }
  const criteria=original.criteria.map(item=>changed.get(item.criterionId)??item);
  // Keep the call identity of unchanged grades. The original assessment owns
  // replaced grades and remains reachable through previous.
  const retained=new Set(criteria.flatMap(row=>row.reviews?.map(review=>review.attemptId)??[]));
  const attempts=original.attempts?.filter(attempt=>retained.has(attempt.attemptId));
  const assessment=sealAssessment({...plan,scoringSha256:original.scoringSha256},run,{...trial,criteria,attempts:attempts?.length?attempts:undefined},{
    previous:reference,comparedWith:original.comparedWith,reviewer,human:{source:'terminal',comment,criteria:[...changed.keys()]},
  });
  if (!isAssessmentResult(assessment)) throw invalid('Invalid human assessment.');
  const ws=transaction.files.open(project);
  const key=digest(JSON.stringify([reference,reviewer,comment,criteria]));
  const prior=transaction(ws,db=>{
    const existing=db.read('human-review',key);
    if (existing) {
      if (typeof existing.value!=='string') throw conflict('Invalid review reference.');
      return existing.value;
    }
    db.save('assessment',assessment.reference.assessmentId,assessment,0);
    db.save('human-review',key,assessment.reference.assessmentId,0);
  });
  return assessmentFor(transaction, plan,run,trial,{...reference,assessmentId:prior??assessment.reference.assessmentId});
}

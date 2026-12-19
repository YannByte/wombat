import { isSkillEvaluation } from '@wombat/protocol/records';
import type {EvaluationStorage} from '../storage.js';
import type { CaseSource } from '@wombat/workspace';
import { type Command, type EvaluationPlan, type SkillEvaluation } from '@wombat/protocol/contracts';
import { digest, storageError } from '@wombat/runtime';
import path from 'node:path';
import { assessmentFor } from './assessment.js';
import { conflict, invalid, readEvaluation, selectRun, type TrialReference } from './records.js';
import { trialDetails } from './task-files.js';

type Save=Extract<Command,{action:'case_save'}>;
export function skillRecord(transaction: EvaluationStorage, id:string):SkillEvaluation {
  const ws=transaction.files.locate(id);
  const raw=ws && transaction(ws,db=>db.read('skill',id)?.value);
  if (!ws || !isSkillEvaluation(raw) || raw.kind!=='skill_evaluation' || raw.evaluationId!==id ||
      raw.project!==ws.project || raw.reportPath!==path.join(ws.root,'reports','skill-'+id+'.json')) throw storageError();
  return raw;
}

// Keep failures within the selected run and exclude borrowed baselines.
export function verifiedFailures(transaction: EvaluationStorage, request:Extract<Command,{action:'case_draft'}>) {
  if (!request.fromEvaluationId || request.mode!=='from_correction' || request.source)
    throw invalid('Choose one source for the draft.');
  const record=readEvaluation(transaction,request.fromEvaluationId);
  const {plan,request:original}=record;
  const run=selectRun(record,request.fromRunId);
  if (plan.project!==transaction.files.projectRoot(request.project) || plan.target!==request.target || run?.status!=='completed')
    throw invalid('Choose a completed task for this project and target.');
  const failed=[run.baseline,run.candidate].flatMap(ref=>{
    if (!ref || ref.evaluationId!==plan.evaluationId) return [];
    const trial=run.trials.find(t=>t.trialId===ref.trialId);
    if (!trial) throw storageError();
    const failures=assessmentFor(transaction, plan,run,trial,ref).criteria.filter(c=>c.mandatory!==false && c.status==='fail');
    return failures.length?[{reference:ref,failures}]:[];
  });
  if (!failed.length) throw invalid('Select a failed task in this project.');
  return {project:plan.project,target:plan.target,evaluationId:plan.evaluationId,
    references:failed.map(item=>item.reference),
    evidence:{prompt:original.prompt,failures:failed.flatMap(item=>item.failures)}};
}

// Pin the selected run's own trial, never a borrowed baseline.
export function verifiedCaseSource(transaction: EvaluationStorage, request:Save):CaseSource {
  const {fromEvaluationId,fromSkillEvaluationId,probes}=request;
  if (request.fromTaskId || !!fromEvaluationId===!!fromSkillEvaluationId || request.source || request.files ||
      request.requires || request.prompt!==undefined || request.criteria || request.blind || request.origin)
    throw invalid('Use the selected evaluation as the only source of task materials.');
  const project=transaction.files.projectRoot(request.project);
  if (fromSkillEvaluationId) {
    const r=skillRecord(transaction, fromSkillEvaluationId);
    if (r.project!==project || !r.completed || !probes?.length || r.cases.length!==probes.length ||
        r.cases.some(c=>!probes.some(p=>p.id===c.id && p.kind===c.kind &&
          (!c.split || c.split===p.split) && digest(p.prompt)===c.promptSha256)))
      throw invalid('Resubmit all original probes from a completed Skill evaluation.');
    return {kind:'skill_trigger',evaluationId:fromSkillEvaluationId,project,target:r.target,inputs:r.inputs,probes};
  }
  if (!fromEvaluationId || probes) throw invalid('Select a task evaluation.');
  const record=readEvaluation(transaction,fromEvaluationId);
  const {plan,request:original}=record;
  const run=selectRun(record,request.fromRunId);
  const ref=run?.candidate??run?.baseline;
  const trial=run?.trials.find(t=>t.trialId===ref?.trialId);
  if (plan.project!==project || run?.status!=='completed' || !trial || ref?.evaluationId!==fromEvaluationId)
    throw invalid('Select a completed task trial from this project.');
  assessmentFor(transaction, plan,run,trial,ref);
  const source:CaseSource={kind:'task',evaluationId:fromEvaluationId,project,target:plan.target,trial:ref,
    prompt:original.prompt,requires:plan.requires,criteria:plan.criteria,blind:plan.blind,inputs:plan.inputs};
  if (request.inputMode==='frozen_fixture') {
    const documents=trialDetails(transaction.files, trial)?.documents??[];
    let total=0;
    source.fixture=plan.inputs.map(input=>{
      const matches=documents.filter(d=>d.kind==='input' && d.name===input.path);
      if (matches.length!==1) throw conflict('The archived trial input cannot be verified.');
      const bytes=Buffer.from(matches[0].base64,'base64');
      total+=bytes.length;
      if (bytes.length>1024*1024 || total>4*1024*1024 || digest(bytes)!==input.sha256)
        throw conflict('The archived trial input changed or exceeds the Case limit.');
      return {...input,bytes};
    });
  }
  return source;
}

import type {ExecutionRecord,Observation} from '@wombat/workspace';
import {digest,fingerprint} from '@wombat/runtime';
import type {EvaluationStorage} from '../storage.js';
import {readEvaluation,invalid} from './records.js';
import {assessedTrial} from './assessment.js';
import {artifactsIntact,trialDetails} from './task-files.js';

// Only the evaluation owner may open the sealed event stream. No command output
// or session paths leave the provider. The reference grants no additional scope.
export function traceRecord(storage:EvaluationStorage,project:string,agent:string,reference:string):ExecutionRecord {
  const [kind,evaluationId,runId,trialId,assessmentId,...extra]=reference.split(':');
  const ambiguous=()=>invalid('Select an intact trial and assessment for this project.');
  if(kind!=='trial'||extra.length||![evaluationId,runId,trialId].every(id=>/^[0-9a-f_-]{32,64}$/.test(id))||
    !/^[a-f0-9]{64}$/.test(assessmentId))throw ambiguous();
  const {plan,runs}=readEvaluation(storage,evaluationId);
  if(plan.project!==project||agent!==plan.agent)throw ambiguous();
  const run=runs.find(r=>r.runId===runId),raw=run?.trials.find(t=>t.trialId===trialId);
  if(!run||run.status!=='completed'||raw?.status!=='completed'||!raw.trace?.detailSha256||
      !artifactsIntact(storage.files,raw))throw ambiguous();
  const trial=assessedTrial(storage,plan,run,raw,{evaluationId,runId,trialId,assessmentId});
  const details=trialDetails(storage.files,trial);
  if(!details?.events)throw ambiguous();
  const harness=raw.trace.harness;
  const events:Observation[]=[{location:'0',phase:'context',anchor:harness?.sha256&&harness.status==='observed'?
    {asset:harness.target,version:harness.sha256,location:'entry',role:'loaded',layers:['C']}:undefined}];
  const checks=plan.criteria.filter(c=>c.kind==='command');
  const goals=checks.map(c=>c.command);
  const commands=new Map(details.commands.map(c=>[c.itemId,c.command]));
  for(const [index,event] of details.events.entries()){
    const base={location:String(index+1),call:event.itemId};
    if(event.kind!=='command'){events.push({...base,phase:'update'});continue;}
    const value=commands.get(event.itemId)??'';
    const inner=/^\/(?:usr\/)?bin\/(?:ba|z)?sh -l?c '([^']+)'$/.exec(value)?.[1];
    const command=[value,inner].find(v=>v&&digest(v)===event.commandSha256);
    const check=checks.find(c=>trial.criteria.some(r=>r.criterionId===c.id&&r.itemIds?.includes(event.itemId)))??
      checks.find(c=>command===c.command);
    events.push({...base,phase:event.phase==='started'?'request':'result',command,
      exit:event.phase==='finished'?event.exitCode:undefined,durationMs:event.durationMs,
      eventType:check?'VerificationEvent':undefined});
  }
  for(const result of trial.criteria){
    const links=events.filter(e=>e.phase==='result'&&e.call&&result.itemIds?.includes(e.call))
      .map(e=>({from:e.location,family:'artifact-state' as const,basis:'sealed criterion evidence'}));
    events.push({phase:'update',location:String(events.length),eventType:'VerificationEvent',links,
      verdict:result.status,criterion:digest(result.criterionId)});
  }
  return {id:trialId,trial:true,version:fingerprint([raw.trace.detailSha256,assessmentId,plan.snapshotSha256]),
    conditions:plan.snapshotSha256,reference,goal:goals.join('\n'),events,outcome:'completed',
    ended:trial.finishedAt?Date.parse(trial.finishedAt):undefined,
    gaps:[...raw.trace.complete?[]:['INCOMPLETE_TRACE'],...trial.criteria.some(c=>c.status==='unconfirmed')?['ACCEPTANCE_UNKNOWN']:[]]};
}

import {localStorage} from '@wombat/storage';
import {instructionReport,uuid,outcomes,suiteRows,editSummary,reviewComparison,evaluationUsage} from '@wombat/evaluation';
import {CoreError,type OperationInput,type HarnessResult} from '../contracts.js';

const invalid=(field:string):never=>{throw new CoreError('INVALID_DEFINITION','Check the required field.',{field});};

export type ReportRequest={project:string;id:string;runId?:string;sections?:readonly string[]};
type Read=(request:OperationInput)=>Promise<HarnessResult>;

export async function report({project,id,runId,sections=[]}:ReportRequest,call:Read){
  const show=(section:string)=>sections.includes(section)||sections.includes('details');
  const evaluation=async()=>{
    const result=await call({action:'evaluation_status',evaluationId:id,runId});
    return result.kind==='evaluation'&&result.plan.project===project?result:invalid('evaluation');
  };
  const suite=async(suiteRunId:string)=>{
    const result=await call({action:'suite_status',project,suiteRunId});
    return result.kind==='suite'?result:invalid('suite');
  };
  async function revision(changeId?:string,hash?:string,proof?:Extract<HarnessResult,{kind:'change'}>['verification']){
    if(!show('diff')&&!show('evidence')||!changeId||!hash)return;
    const review=await call({action:'change_review',project,changeId,revision:hash});
    if(review.kind!=='change'||review.project!==project||review.revision!==hash)return invalid('change');
    return {...review,verification:review.verification??proof};
  }
  function changes(review?:Extract<HarnessResult,{kind:'change'}>){
    if(!show('diff'))return {};
    return {diff:review?.diff??null,...review?.diff?{edits:editSummary(review.diff)}:{},changeId:review?.changeId,revision:review?.revision,
      activationVersion:review?.activationVersion,unverifiedPaths:review?.unverifiedPaths};
  }
  if (runId&&(uuid.test(id)||/^[a-f0-9]{64}$/.test(id))) invalid('run');
  if (/^[a-f0-9]{64}$/.test(id)) {
    const history=await call({action:'improvement_status',project,explorationId:id,includeUsage:show('usage')});
    if (history.kind!=='improvement') return invalid('report');
    const candidate=history.selection?.revision??(history.candidates.length===1?history.candidates[0]:undefined);
    const review=await revision(candidate?.changeId,candidate?.revision,
      history.verification?.status==='passed'?history.verification.reference:undefined);
    const proof=history.verification;
    const attempt=proof?.status==='passed'&&candidate&&history.attempts.find(a=>a.attemptId===proof.attemptId&&
      a.revision?.changeId===candidate.changeId&&a.revision.revision===candidate.revision);
    const verifiedRevision=attempt&&proof.kind==='static'&&proof.recheckId&&proof.recheckId===attempt.recheckId?'static':
      attempt&&proof.kind==='behavioral'&&proof.reference&&attempt.evidence&&
      proof.reference.trialId===attempt.evidence.trialId&&proof.reference.runId===attempt.evidence.runId&&
      proof.reference.evaluationId===attempt.evidence.evaluationId?'behavioral':undefined;
    const subject=candidate&&{id,changeId:candidate.changeId,revision:candidate.revision};
    const observations=history.observations??[];
    const stage=history.reason==='CANCELLED'||history.reason==='STOPPED'?'cancelled':
      history.runState?.status==='failed'?'failed':
      history.reason==='TRIAL_READY'&&history.status==='stopped'?'trial_ready':history.status;
    const trial=stage==='trial_ready'?{
      preserved:observations.filter(o=>o.outcome==='preserved').length,
      unconfirmed:observations.filter(o=>o.outcome==='unconfirmed').length,
      observed:observations.length,
      recommendation:observations.some(o=>o.outcome==='regressed')?'keep_original':'verify_independently',
    }:undefined;
    return {review,subject,label:history.status,data:{id,state:history.status,reason:history.reason,
      stage,trial,
      regressions:history.observations?.filter(o=>o.outcome==='regressed').length,
      ...changes(review),...show('tasks')?{tasks:history.observations?.length?history.observations:null}:{},
      ...show('evidence')?{gaps:history.gaps,evidence:history.attempts.map(({attemptId,reason,evidence,recheckId,revision})=>
        ({attemptId,reason,evidence,recheckId,revision}))}: {},
      ...show('details')?{candidates:history.candidates,decision:history.decision,assemblySha256:history.assemblySha256,verifiedRevision,
        elapsedMs:history.runState?.usage.elapsedMs,sessions:history.runState?.usage.sessions??history.tokenUsage?.total.sessions}:{},
      attempts:history.attempts.length,verification:history.verification,selection:history.selection,
      ...show('usage')?{usage:history.runState||history.tokenUsage?{...history.runState?.usage,tokens:history.tokenUsage}:null}:{}}};
  }
  const trialRecord=instructionReport(localStorage().evaluation,project,id);
  if(trialRecord){
    if(runId&&runId!==id.slice(13))return invalid('run');
    const review=await revision(trialRecord.changeId,trialRecord.revision);
    return {review,label:{execution:trialRecord.execution,passRate:null},data:{...trialRecord,...changes(review),nativeTrial:true}};
  }
  const s=uuid.test(id)?await suite(id):await evaluation();
  const source=s.kind==='suite'?s:s.run;
  const state=source?.status??(s.kind==='evaluation'&&s.plan.status==='blocked'?'blocked':'planned');
  const stats=outcomes(s);
  const target=s.kind==='suite'?s:s.plan;
  const review=await revision(target.changeId,target.revision,s.kind==='evaluation'&&stats.verdict==='passed'?s.run?.candidate:undefined);
  const cache=new Map<string,Extract<HarnessResult,{kind:'evaluation'}>>();
  const overview=show('evidence')?undefined:await reviewComparison(s);
  // Do not recommend adoption based on a rollup if the underlying assessments are missing.
  const detailed=overview&&overview.recommendation!=='adopt'&&!overview.criteria.some(r=>r.regressions.length)?overview:await reviewComparison(s,async ref=>{
    const {evaluationId,runId}=ref;
    if(s.kind==='evaluation'&&s.plan.evaluationId===evaluationId&&s.run?.runId===runId)return s;
    const key=JSON.stringify([evaluationId,runId]);
    if(!cache.has(key)){
      try{
        const child=await call({action:'evaluation_status',evaluationId,runId});
        if(child.kind!=='evaluation'||child.plan.project!==project||child.plan.evaluationId!==evaluationId||
          child.run?.runId!==runId||s.kind==='suite'&&(child.plan.parentRun?.kind!=='suite'||child.plan.parentRun.id!==(s.sourceSuiteRunId??s.suiteRunId)))
          return;
        if(cache.size>=4)cache.clear();
        cache.set(key,child);
      }catch(e){
        if(e instanceof CoreError&&['EVALUATION_NOT_FOUND','INVALID_RECORD','TRIAL_NOT_FOUND'].includes(e.code))return;
        throw e;
      }
    }
    return cache.get(key);
  },review?.diff);
  const comparison=show('evidence')?detailed:{...detailed,rounds:undefined};
  const lessons=s.kind==='evaluation'?s.plan.lessons?.map(ref=>{
    const uses=s.plan.lessonUses?.filter(use=>use.lessonId===ref.lessonId && use.revision===ref.revision)??[];
    return {...ref,application:uses.some(use=>use.effect!=='criterion')?'candidate':
      uses.length?'criterion':'reference',uses};
  }):undefined;
  const reason=source?.reason??(s.kind==='evaluation'?s.plan.capabilityGap:s.rows.find(row=>row.reason)?.reason);
  const regressions=s.kind==='suite'?s.rows.filter(r=>r.pair?.regression||r.comparisons?.some(c=>c.outcome==='regressed')).length:
    s.run?.comparisons.filter(c=>c.outcome==='regressed').length;
  const tasks=s.kind==='suite'?suiteRows(s,false).map(({title,caseId,revision,repetition,status,outcome,reason},index)=>
    ({title,caseId,caseRevision:revision,repetition,status,outcome,reason,...s.rows[index].pair})):
    s.run?.comparisons.length?s.run.comparisons.map(({criterionId,outcome,mandatory})=>({criterionId,outcome,mandatory:mandatory!==false})):
      s.run?.trials.map(trial=>({side:trial.specId,status:trial.status,criteria:trial.criteria.map(({criterionId,status})=>({criterionId,status}))}));
  const evidence=s.kind==='suite'?s.rows.map(({caseId,revision,repetition,scopeSha256,trials,criteria,stats,comparisons,reason,skillEvaluationIds})=>
    ({caseId,caseRevision:revision,repetition,scopeSha256,trials,criteria,stats,comparisons,reason,skillEvaluationIds})):
    s.run&&{baseline:s.run.baseline,candidate:s.run.candidate,comparisons:s.run.comparisons,
      taskKey:s.plan.taskKey,fixture:s.plan.fixture,parent:s.plan.parentRun,promptSha256:s.plan.promptSha256,
      snapshotSha256:s.plan.snapshotSha256,interactionSha256:s.plan.interactionSha256,methodSha256:s.plan.methodSha256,
      trials:s.run.trials.map(({trialId,specId,status,trace,criteria,actual})=>({
        trialId,specId,status,actual,traceComplete:trace?.complete,
        criteria:criteria.map(({criterionId,status,evidence,itemIds,mandatory})=>({criterionId,status,evidence,itemIds,mandatory:mandatory!==false})),
        commands:trace?.events.filter(e=>e.kind==='command'&&e.phase==='finished')
          .map(({itemId,commandSha256,exitCode})=>({itemId,commandSha256,exitCode})),
      }))};
  const subject=target.changeId&&target.revision&&(s.kind==='suite'||s.run)?
    {changeId:target.changeId,revision:target.revision,...s.kind==='suite'?{id:s.suiteRunId}:{id:s.plan.evaluationId,runId:s.run?.runId}}:undefined;
  return {review,subject,label:{execution:stats.execution,passRate:stats.passRate},
    data:{id,state,reason,lessons,regressions,comparison,...changes(review),
      ...show('evidence')?{changeId:target.changeId,revision:target.revision,assemblySha256:target.assemblySha256}: {},
      ...show('tasks')?{tasks:tasks?.length?tasks:null}:{},...show('evidence')?{evidence:evidence??null}:{},
      ...show('details')?{agent:s.kind==='suite'?s.agent:s.plan.agent,models:s.kind==='suite'?s.models:[s.plan.model],
        maxSessions:target.maxSessions,...s.kind==='suite'?{summary:s.summary}:{} }:{},...s.kind==='evaluation'?{evaluationId:s.plan.evaluationId,runId:s.run?.runId}:{},...stats,sessions:source?.sessions??0,elapsedMs:source?.elapsedMs??null,
      ...show('usage')?{usage:source?.usage?evaluationUsage(source.usage):null}:{}}};
}

import {terminal} from '../session.js';
import type {CatalogReply} from '../ports.js';
import {CoreError,type OperationInput,type HarnessResult} from '../contracts.js';

const invalid=(field:string):never=>{throw new CoreError('INVALID_DEFINITION','Check the required field.',{field});};
export function evaluationRef(ref:string,explicit?:string) {
  const [evaluationId,inline,...extra]=ref.split(':');
  if (!evaluationId||extra.length||inline===''||inline&&explicit) invalid('run');
  return {evaluationId,runId:inline??explicit};
}

export async function readResult(command:string,args:string[],project:string,get:(key:string)=>string|undefined,
    flags:Set<string>,call:(request:OperationInput)=>Promise<HarnessResult>):Promise<CatalogReply> {
  const {isAgent,facts:{uuid,outcomes,suiteRows,suiteDiff,evaluationUsage}}=terminal().operations;
  const [id]=args;
  const required=(key:string)=>get(key)??invalid(key);
  const suite=async(suiteRunId:string)=>{
    const s=await call({action:'suite_status',project,suiteRunId});
    return s.kind==='suite'?s:invalid('suite');
  };
  const evaluation=async(ref:string)=>{
    const {evaluationId,runId}=evaluationRef(ref,get('run'));
    const e=await call({action:'evaluation_status',evaluationId,runId});
    return e.kind==='evaluation'&&e.plan.project===project?e:invalid('evaluation');
  };
  if (command==='suite results'||command==='suite diff') {
    const left=await suite(id);
    if (command==='suite results') {
      const data=suiteRows(left,flags.has('failed'));
      return {kind:'record',label:{state:left.status,count:data.length},data};
    }
    const right=await suite(args[1]);
    return {kind:'record',label:{left:id,right:args[1]},data:suiteDiff(left,right)};
  }
  if (command==='report') {
    const show=(section:string)=>flags.has(section)||flags.has('details');
    async function revision(changeId?:string,hash?:string,proof?:Extract<HarnessResult,{kind:'change'}>['verification']){
      if(!show('diff')||!changeId||!hash)return;
      const review=await call({action:'change_review',project,changeId,revision:hash});
      if(review.kind!=='change'||review.project!==project||review.revision!==hash)return invalid('change');
      return {...review,verification:review.verification??proof};
    }
    function changes(review?:Extract<HarnessResult,{kind:'change'}>){
      if(!show('diff'))return {};
      return {diff:review?.diff??null,changeId:review?.changeId,revision:review?.revision,
        activationVersion:review?.activationVersion,unverifiedPaths:review?.unverifiedPaths};
    }
    if (get('run')&&(uuid.test(id)||/^[a-f0-9]{64}$/.test(id))) invalid('run');
    if (/^[a-f0-9]{64}$/.test(id)) {
      const history=await call({action:'improvement_status',project,explorationId:id,includeUsage:show('usage')});
      if (history.kind!=='improvement') return invalid('report');
      const candidate=history.selection?.revision??(history.candidates.length===1?history.candidates[0]:undefined);
      const review=await revision(candidate?.changeId,candidate?.revision,
        history.verification?.status==='passed'?history.verification.reference:undefined);
      return {kind:'record',review,label:history.status,data:{id,state:history.status,reason:history.reason,
        regressions:history.observations?.filter(o=>o.outcome==='regressed').length,
        ...changes(review),...show('tasks')?{tasks:history.observations?.length?history.observations:null}:{},
        ...show('evidence')?{gaps:history.gaps,evidence:history.attempts.map(({attemptId,reason,evidence,recheckId,revision})=>
          ({attemptId,reason,evidence,recheckId,revision}))}: {},
        ...show('details')?{candidates:history.candidates,decision:history.decision}:{},
        attempts:history.attempts.length,verification:history.verification,selection:history.selection,
        ...show('usage')?{usage:history.runState?{...history.runState.usage,tokens:history.tokenUsage}:null}:{}}};
    }
    const s=uuid.test(id)?await suite(id):await evaluation(id);
    const source=s.kind==='suite'?s:s.run;
    const state=source?.status??(s.kind==='evaluation'&&s.plan.status==='blocked'?'blocked':'planned');
    const stats=outcomes(s);
    const lessons=s.kind==='evaluation'?s.plan.lessons?.map(ref=>{
      const uses=s.plan.lessonUses?.filter(use=>use.lessonId===ref.lessonId && use.revision===ref.revision)??[];
      return {...ref,application:uses.some(use=>use.effect!=='criterion')?'candidate':
        uses.length?'criterion':'reference',uses};
    }):undefined;
    const reason=source?.reason??(s.kind==='evaluation'?s.plan.capabilityGap:s.rows.find(row=>row.reason)?.reason);
    const target=s.kind==='suite'?s:s.plan;
    const review=await revision(target.changeId,target.revision,s.kind==='evaluation'&&stats.verdict==='passed'?s.run?.candidate:undefined);
    const regressions=s.kind==='suite'?s.rows.filter(r=>r.pair?.regression||r.comparisons?.some(c=>c.outcome==='regressed')).length:
      s.run?.comparisons.filter(c=>c.outcome==='regressed').length;
    const tasks=s.kind==='suite'?suiteRows(s,false).map(({title,caseId,repetition,status,outcome,reason},index)=>
      ({title,caseId,repetition,status,outcome,reason,...s.rows[index].pair})):
      s.run?.comparisons.length?s.run.comparisons.map(({criterionId,outcome})=>({criterionId,outcome})):
        s.run?.trials.map(trial=>({side:trial.specId,status:trial.status,criteria:trial.criteria.map(({criterionId,status})=>({criterionId,status}))}));
    const evidence=s.kind==='suite'?s.rows.map(({caseId,repetition,trials,criteria,stats,comparisons,reason,skillEvaluationIds})=>
      ({caseId,repetition,trials,criteria,stats,comparisons,reason,skillEvaluationIds})):
      s.run&&{baseline:s.run.baseline,candidate:s.run.candidate,comparisons:s.run.comparisons};
    return {kind:'record',review,label:{execution:stats.execution,passRate:stats.passRate},
      data:{id,state,reason,lessons,regressions,...changes(review),
        ...show('tasks')?{tasks:tasks?.length?tasks:null}:{},...show('evidence')?{evidence:evidence??null}:{},
        ...show('details')?{agent:s.kind==='suite'?s.agent:s.plan.agent,models:s.kind==='suite'?s.models:[s.plan.model],
          maxSessions:target.maxSessions,...s.kind==='suite'?{summary:s.summary}:{} }:{},...s.kind==='evaluation'?{evaluationId:s.plan.evaluationId,runId:s.run?.runId}:{},...stats,sessions:source?.sessions??0,elapsedMs:source?.elapsedMs??null,
        ...show('usage')?{usage:source?.usage?evaluationUsage(source.usage):null}:{}}};
  }
  const lessons=async(request:OperationInput)=>{
    const result=await call(request);
    return result.kind==='lesson'?result:invalid('lesson');
  };
  if (command==='lesson list') {
    const data=(await lessons({action:'lesson_list',project})).catalog??[];
    return {kind:'record',label:String(data.length),data};
  }
  const request=async()=>{
    if (command==='lesson suggest') {
      const source=get('source'),from=get('from');
      if (get('run')&&!from||!!source===!!from||source&&get('criterion')) return invalid('from');
      const record=from?await evaluation(from):undefined;
      const agent=record?.plan.agent??get('agent')??'codex';
      if (!isAgent(agent)||record&&(get('target')||get('agent'))) return invalid('agent');
      const common={project,agent,taskKey:record?.plan.taskKey??get('task-key')??required('topic'),
        target:record?.plan.target??required('target'),topic:required('topic'),practice:required('practice'),
        counterexample:required('counterexample'),invalidWhen:required('invalid-when')};
      if (source) return lessons({action:'lesson_propose',...common,source:{path:source}});
      const improved=record?.run?.comparisons.filter(c=>c.outcome==='improved')??[];
      return lessons({action:'lesson_propose',...common,verification:record?.run?.candidate??invalid('from'),
        criterionId:get('criterion')??(improved.length===1?improved[0].criterionId:invalid('criterion'))});
    }
    if (command==='lesson review') return lessons({action:'lesson_review',project,lesson:{lessonId:id,revision:get('revision')}});
    // Only the caller knows which revision was reviewed.
    const lesson={lessonId:id,revision:required('revision')};
    if (command==='lesson confirm') return lessons({action:'lesson_confirm',project,lesson});
    if(command!=='lesson test')return invalid('command');
    const control=(await evaluation(required('control'))).run?.candidate??invalid('control');
    const treatment=(await evaluation(required('treatment'))).run?.candidate??invalid('treatment');
    return lessons({action:'lesson_holdout',project,lesson,control,treatment});
  };
  const result=await request();
  return {kind:'record',waiting:!!result.gap,label:result.gap??result.impact??result.lessons[0]?.lessonId??id,data:result};
}

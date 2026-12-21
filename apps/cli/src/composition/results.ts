import {CoreError,type OperationInput,type HarnessResult} from '@wombat/protocol';
import {type Result} from '@wombat/runtime';
import {uuid,outcomes,suiteRows,suiteDiff,evaluationUsage} from '@wombat/evaluation';
import {isAgent} from './agents.js';

const invalid=(field:string):never=>{throw new CoreError('INVALID_DEFINITION','Check the required field.',{field});};
export function evaluationRef(ref:string,explicit?:string) {
  const [evaluationId,inline,...extra]=ref.split(':');
  if (!evaluationId||extra.length||inline===''||inline&&explicit) invalid('run');
  return {evaluationId,runId:inline??explicit};
}

export async function readResult(command:string,args:string[],project:string,get:(key:string)=>string|undefined,
    flags:Set<string>,call:(request:OperationInput)=>Promise<HarnessResult>):Promise<Result<unknown>> {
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
      const data=suiteRows(left,flags.has('--failed'));
      return {status:'completed',summary:left.status+' · '+data.length,data};
    }
    const right=await suite(args[1]);
    return {status:'completed',summary:id+' → '+args[1],data:suiteDiff(left,right)};
  }
  if (command==='report') {
    if (get('run')&&(uuid.test(id)||/^[a-f0-9]{64}$/.test(id))) invalid('run');
    if (/^[a-f0-9]{64}$/.test(id)) {
      const history=await call({action:'improvement_status',project,explorationId:id,includeUsage:flags.has('--usage')});
      if (history.kind!=='improvement') return invalid('report');
      return {status:'completed',summary:history.status,data:{id,state:history.status,reason:history.reason,
        attempts:history.attempts.length,verification:history.verification,selection:history.selection,
        ...flags.has('--usage')?{usage:history.runState?{...history.runState.usage,tokens:history.tokenUsage}:null}:{}}};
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
    return {status:'completed',summary:stats.execution+' · '+(stats.passRate===null?'N/A':Math.round(100*stats.passRate)+'%'),
      data:{id,state,reason,lessons,...s.kind==='evaluation'?{evaluationId:s.plan.evaluationId,runId:s.run?.runId}:{},...stats,sessions:source?.sessions??0,elapsedMs:source?.elapsedMs??null,
        ...flags.has('--usage')?{usage:source?.usage?evaluationUsage(source.usage):null}:{}}};
  }
  const lessons=async(request:OperationInput)=>{
    const result=await call(request);
    return result.kind==='lesson'?result:invalid('lesson');
  };
  if (command==='lesson list') {
    const data=(await lessons({action:'lesson_list',project})).catalog??[];
    return {status:'completed',summary:String(data.length),data};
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
    const control=(await evaluation(required('control'))).run?.candidate??invalid('control');
    const treatment=(await evaluation(required('treatment'))).run?.candidate??invalid('treatment');
    return lessons({action:'lesson_holdout',project,lesson,control,treatment});
  };
  const result=await request();
  return {status:result.gap?'waiting':'completed',summary:result.gap??result.impact??result.lessons[0]?.lessonId??id,data:result};
}

import {lookup} from './references.js';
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
  const {isAgent,report,facts:{suiteRows,suiteDiff}}=terminal().operations;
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
    const ref=lookup(project,id,'D');
    if(ref){
      // A diagnosis UUID is indistinguishable from a suite ID. Only a scoped
      // diagnosis reference may select this read. Never widen an issue reference.
      if(!flags.has('html')||get('run')||ref.issueId||ref.position)return invalid('report');
      const source={project,diagnosisId:ref.id};
      const page=await call({action:'diagnosis_issues',...source});
      if(page.kind!=='diagnosis'||page.diagnosisId!==ref.id||page.checkId!==ref.checkId)return invalid('diagnosis');
      const focus=page.priority?.focus;
      let detail;
      if(focus){
        const selected=await call({action:'diagnosis_show',...source,issueId:focus.issueId});
        if(selected.kind!=='diagnosis'||selected.diagnosisId!==ref.id||selected.checkId!==ref.checkId||
            selected.issues[0]?.id!==focus.issueId)return invalid('diagnosis');
        detail=selected.details?.find(d=>d.id===focus.detailId&&d.execution===focus.execution);
      }
      return {kind:'record',label:id,data:{kind:'diagnosis',id,diagnosis:{...page,details:detail?[detail]:[]}}};
    }
    const {evaluationId,runId}=evaluationRef(id,get('run'));
    return {kind:'record',...await report({project,id:evaluationId,runId,sections:flags.has('html')?['details']:[...flags]},call)};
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

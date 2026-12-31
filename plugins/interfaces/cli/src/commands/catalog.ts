import {integer,isRepetitionCount} from './human-input.js';
import {terminal} from '../session.js';
import {preview,previewCases} from './preview.js';
import type {CatalogReply} from '../ports.js';
import path from 'node:path';
import {CoreError,type EvaluationPlan,type AgentId,type OperationInput} from '../contracts.js';
import type {HarnessResult} from '../contracts.js';
const action=(value:HarnessResult):CatalogReply=>({kind:'result',value});
import {evaluationRef,readResult} from './results.js';

const inputError=(field:string):never=>{throw new CoreError('INVALID_DEFINITION','Invalid field.',{field});};
const repeated=['requires','input','expect','preserve','check'];
const taskFields=['task','inputs'];
const caseFields=[...taskFields,'requires','target','name','expect','preserve','check','artifact','artifact-sha256'];
export async function catalog(command:string,args:string[],values:Map<string,string[]>,flags:Set<string>,signal:AbortSignal):Promise<CatalogReply> {
  const get=(key:string)=>values.get(key)?.[0];
  const number=(key:string)=>{
    const value=get(key);
    return value===undefined?undefined:integer(value,key,1,inputError);
  };
  const requireField=(key:string)=>get(key)??inputError(key);
  const {currentAgent,isAgent,instructionTarget,request,projectRoot,previewComparison,facts:{definition,digest,scopedId,changeDiff,validateCriterion}}=terminal().operations;
  const project=projectRoot(path.resolve(get('project')??process.cwd()));
  const call=(input:OperationInput)=>request(input,{signal});
  const material=(name:string,optional=false)=>terminal().operations.material(project,name,optional);
  const file=get('file')??(command==='task import'?args[0]:undefined);
  const sourceRef=get('source-ref');
  if (command==='task import' && (sourceRef!==undefined || get('agent')!==undefined)) {
    if (!sourceRef || !get('agent') || file || get('task') || get('input')) inputError('source-ref');
  }
  if (file) {
    if (get('file')&&args.length) inputError('file');
    const fields=command==='task import'?taskFields:command==='compare'?[...caseFields,'change']:caseFields;
    if ([...fields,'input','from','from-task','case','suite','revision'].some(key=>get(key))) inputError('file');
    for (const [key,list] of definition(material(file)!,fields)) {
      if (!repeated.includes(key)&&list.length!==1) inputError(key);
      values.set(key,list);
    }
  }
  const agent=():AgentId=>{
    const selected=get('agent')??currentAgent()??inputError('agent');
    return isAgent(selected)?selected:inputError('agent');
  };
  const execution=()=>{
    const maxSessions=number('sessions');
    const trialTimeoutMs=number('trial-timeout-ms');
    if(trialTimeoutMs!==undefined&&(trialTimeoutMs<1000||trialTimeoutMs>300000))inputError('trial-timeout-ms');
    return {trialTimeoutMs,agent:agent(),model:requireField('model'),reviewerModel:get('reviewer-model'),maxSessions};
  };
  const files=values.get('input')??[];
  const criteria=()=>{
    const rules:EvaluationPlan['criteria']=[];
    const artifact=get('artifact')??'report.txt';
    for (const key of ['expect','preserve','check']) for (const value of values.get(key)??[]) {
      const id=key+'-'+(rules.length+1);
      if (key==='check') rules.push({id,purpose:'improve',kind:'command',command:value});
      else rules.push({id,purpose:key==='expect'?'improve':'preserve',kind:'content',path:artifact,rubric:value});
    }
    const expectedSha256=get('artifact-sha256');
    if (expectedSha256!==undefined && (!get('artifact') || !/^[a-f0-9]{64}$/.test(expectedSha256))) inputError('artifact-sha256');
    if (expectedSha256||!rules.length&&get('artifact'))
      rules.push({id:'artifact',purpose:'improve',kind:'artifact',path:artifact,expectedSha256});
    if (!rules.length||rules.length>8) inputError('expect');
    for (const rule of rules) validateCriterion(rule,get('target')??'*');
    return rules;
  };
  const shown=(data:unknown,summary:string):CatalogReply=>({kind:'record',label:summary,data});
  const id=args[0];
  switch (command) {
    case 'task list': {
      const result=await call({action:'task_list',project});
      if (result.kind==='tasks') return shown(result.tasks,String(result.tasks.length));
      break;
    }
    case 'task show': case 'task import': {
      const result=await call(command==='task show'?{action:'task_read',project,taskId:id}:
        sourceRef?{action:'task_resolve',project,agent:agent(),sourceRef,materials:[]}:
        {action:'task_resolve',project,prompt:requireField('task'),materials:files.map(path=>({
          role:'input',path,sha256:digest(material(path)!),retain:true}))});
      if (result.kind==='task') return shown(result,result.taskId);
      break;
    }
    case 'case list': case 'case show': case 'case save': case 'suite create': {
      const title=get('name')??get('task')?.slice(0,100)??get('from')??get('from-task');
      const from=get('from'),task=get('from-task');
      if (get('run')&&!from) inputError('run');
      const ref=from?evaluationRef(from,get('run')):undefined;
      if (from&&[...caseFields.filter(k=>k!=='name'),'input','from-task'].some(k=>get(k))||task&&get('task')) inputError('from');
      const result=await call(command==='case list'?{action:'case_list',project,target:get('target')}:
        command==='case show'?{action:'case_get',project,caseId:id}:
        command==='suite create'?{action:'suite_create',project,suiteId:id,caseIds:requireField('cases').split(',')}:
        {action:'case_save',project,title:title??inputError('name'),...ref?{fromEvaluationId:ref.evaluationId,fromRunId:ref.runId}:
          {target:get('target'),requires:values.get('requires'),criteria:criteria(),...task?{fromTaskId:task,files:files.length?files:undefined}:{prompt:requireField('task'),files}}});
      if (result.kind==='case') {
        if (result.suite) return shown(result,result.suite.id);
        if (result.item) return shown({...result.item,...result.cases[0]},result.item.caseId);
        return shown(result.cases,String(result.cases.length));
      }
      break;
    }
    case 'suite run': case 'compare': {
      const settings=execution();
      const change=command==='compare'?requireField('change'):get('change');
      if (get('revision')&&(!change||!scopedId.test(change))) inputError('revision');
      const caseId=get('case'),suiteId=get('suite')??id;
      if(caseId&&suiteId)inputError('suite');
      const dry=flags.has('dry-run');
      const applyLesson=flags.has('apply-lesson');
      if (applyLesson && (caseId||suiteId||!get('lesson')||!get('task-key')||scopedId.test(change!))) inputError('apply-lesson');
      if ((caseId||suiteId)&&[...caseFields,'input','lesson','lesson-revision','task-key'].some(key=>get(key))) inputError('case');
      const repetitions=number('repetitions');
      if (repetitions!==undefined&&!isRepetitionCount(repetitions)) return inputError('repetitions');
      if (suiteId||caseId) {
        const review=change?await call({action:'change_review',project,changeId:change,revision:get('revision')}):undefined;
        if (review&&(review.kind!=='change'||review.project!==project||review.activeRevision!==review.revision)) return inputError('change');
        const timeoutMs=number('timeout-ms');
        if(dry)return previewCases(project,call,{...settings,timeoutMs},
          {caseId,suiteId,repetitions,change,candidate:review,revision:review?.revision,diff:review?.diff});
        return action(await call({action:'suite_plan',project,mode:'regression',...settings,repetitions,
          timeoutMs,
          caseIds:caseId?[caseId]:undefined,suiteId,changeId:change,revision:review?.revision}));
      }
      const prompt=requireField('task'),rules=criteria();
      const target=get('target')??instructionTarget(settings.agent)??inputError('change');
      if (get('repetitions')) inputError('repetitions');
      for (const name of files) material(name);
      const lessonId=get('lesson');
      if (lessonId&&!get('lesson-revision')||!lessonId&&get('lesson-revision')) inputError('lesson-revision');
      const lessons=lessonId?[{lessonId,revision:requireField('lesson-revision')}]:undefined;
      const registered=scopedId.test(change!);
      if (registered && get('target')) inputError('target');
      const original=registered?null:material(target,true);
      let content=registered?'':material(change!)!;
      if (applyLesson) {
        const review=await call({action:'lesson_review',project,lesson:lessons![0],application:{
          target,agent:settings.agent,model:settings.model,taskKey:requireField('task-key'),content}});
        if (review.kind!=='lesson'||!review.candidateContent) return inputError('apply-lesson');
        content=review.candidateContent;
      }
      if(dry){
        const review=registered?await call({action:'change_review',project,changeId:change!,revision:get('revision')}):undefined;
        if(review&&review.kind!=='change')return inputError('change');
        return preview({...settings,change,target:review?.path??target,paths:files,criteria:rules.map(c=>c.id),
          estimated:await previewComparison(rules,signal),
          diff:review?.diff??changeDiff(path.resolve(project,target),project,{before:original,after:content})});
      }
      const edit=registered?await call({action:'change_review',project,changeId:change!,revision:get('revision')}):
        await call({action:'propose',project,path:target,expectedSha256:original===null?null:digest(original),
        content,goal:get('name')??prompt.slice(0,200)});
      if (edit.kind!=='change') break;
      return action(await call({action:'evaluation_plan',mode:'compare',changeId:edit.changeId,revision:edit.revision,
        prompt,files,requires:values.get('requires'),criteria:rules,taskKey:get('task-key'),lessons,...settings}));
    }
    default:return readResult(command,args,project,get,flags,call);
  }
  throw new CoreError('PROTOCOL_ERROR','Unexpected response.');
}

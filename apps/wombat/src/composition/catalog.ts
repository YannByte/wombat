import {preview,previewCases} from './preview.js';
import {trialCost} from '@wombat/evaluation';
import type {CatalogReply} from '@wombat/interface-cli';
import path from 'node:path';
import {CoreError,type EvaluationPlan,type AgentId,type OperationInput} from '@wombat/protocol';
import {digest,scopedId} from '@wombat/runtime';
import {changeDiff,definition,readMaterial,validateCriterion} from '@wombat/workspace';
import {localStorage} from '@wombat/storage';
import {currentAgent,isAgent,layouts} from './agents.js';
import {runHarness} from './harness.js';
import type {HarnessResult} from '@wombat/protocol';
const action=(value:HarnessResult):CatalogReply=>({kind:'result',value});
import {enforce} from './policy.js';
import {evaluationRef,readResult} from './results.js';

const inputError=(field:string):never=>{throw new CoreError('INVALID_DEFINITION','Invalid field.',{field});};
const repeated=['requires','input','expect','preserve','check'];
const taskFields=['task','inputs'];
const caseFields=[...taskFields,'requires','target','name','expect','preserve','check','artifact','artifact-sha256'];
export async function catalog(command:string,args:string[],values:Map<string,string[]>,flags:Set<string>,signal:AbortSignal):Promise<CatalogReply> {
  const get=(key:string)=>values.get(key)?.[0];
  const requireField=(key:string)=>get(key)??inputError(key);
  const io=localStorage().workspace.files;
  const project=io.projectRoot(path.resolve(get('project')??process.cwd()));
  const call=(request:OperationInput)=>runHarness(request,{signal});
  const material=(name:string,optional=false)=>{
    enforce('material.read',['read']);
    return readMaterial(io,project,layouts.flatMap(item=>item.skillDirectories),name,optional);
  };
  const file=get('file')??(command==='task import'?args[0]:undefined);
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
    const maxSessions=Number(get('sessions')??0);
    if (get('sessions')&&(!Number.isSafeInteger(maxSessions)||maxSessions<1)) inputError('sessions');
    const trialTimeoutMs=get('trial-timeout-ms')===undefined?undefined:Number(get('trial-timeout-ms'));
    if (trialTimeoutMs!==undefined&&(!Number.isSafeInteger(trialTimeoutMs)||trialTimeoutMs<1000||trialTimeoutMs>300000)) inputError('trial-timeout-ms');
    return {trialTimeoutMs,agent:agent(),model:requireField('model'),reviewerModel:get('reviewer-model'),maxSessions:maxSessions||undefined};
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
      if (from&&[...caseFields.filter(k=>k!=='name'),'input','from-task'].some(k=>get(k))||task&&(get('task')||files.length)) inputError('from');
      const result=await call(command==='case list'?{action:'case_list',project,target:get('target')}:
        command==='case show'?{action:'case_get',project,caseId:id}:
        command==='suite create'?{action:'suite_create',project,suiteId:id,caseIds:requireField('cases').split(',')}:
        {action:'case_save',project,title:title??inputError('name'),...ref?{fromEvaluationId:ref.evaluationId,fromRunId:ref.runId}:
          {target:get('target'),requires:values.get('requires'),criteria:criteria(),...task?{fromTaskId:task}:{prompt:requireField('task'),files}}});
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
      const repetitions=get('repetitions')===undefined?undefined:Number(get('repetitions'));
      if (repetitions!==undefined&&repetitions!==1&&repetitions!==3&&repetitions!==5) return inputError('repetitions');
      if (suiteId||caseId) {
        const review=change?await call({action:'change_review',project,changeId:change,revision:get('revision')}):undefined;
        if (review&&(review.kind!=='change'||review.project!==project||review.activeRevision!==review.revision)) return inputError('change');
        if(dry)return previewCases(project,call,{...settings,timeoutMs:get('timeout-ms')?Number(get('timeout-ms')):undefined},
          {caseId,suiteId,repetitions,change,diff:review?.diff});
        return action(await call({action:'suite_plan',project,mode:'regression',...settings,repetitions,
          timeoutMs:get('timeout-ms')===undefined?undefined:Number(get('timeout-ms')),
          caseIds:caseId?[caseId]:undefined,suiteId,changeId:change,revision:review?.revision}));
      }
      const prompt=requireField('task'),rules=criteria();
      const target=get('target')??layouts.find(l=>l.product===settings.agent)?.instructionTarget??inputError('change');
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
          estimated:trialCost(2,rules.some(c=>c.kind==='content'),false).estimated,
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

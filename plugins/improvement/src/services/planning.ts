import type {ImprovementStorage} from '../storage.js';
import type { EvaluateTask } from '@wombat/evaluation';
import { CoreError, type Command } from '@wombat/protocol/contracts';
import {settings} from '@wombat/runtime';
import { validateCriterion } from '@wombat/workspace';
import { planExploration, type ImprovementContext } from './plan-exploration.js';
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
export async function planImprovement(storage:ImprovementStorage, request:Extract<Command,{action:'improvement_plan'}>,
  ports:ImprovementContext,signal:AbortSignal,evaluate:EvaluateTask) {
  if ('mode' in request) return planExploration(storage,request,ports,signal,evaluate);
  const project=storage.files.projectRoot(request.project);
  const all=ports.assets.caseSnapshot(project);
  const item=all.find(row=>row.caseId===request.caseId);
  if (!item||item.revision!==request.revision||item.status!=='active'||ports.assets.caseHealth(item).health!=='ready')
    throw new CoreError('CASE_STALE','Select a current, active Case.');
  if (item.caseType!=='task'||!item.prompt||!item.criteria) throw invalid('Select a task with acceptance criteria.');
  const preserve=item.criteria.filter(rule=>rule.purpose==='preserve').map(rule=>rule.id);
  if (!preserve.length || !item.criteria.some(rule=>rule.purpose==='improve'))
    throw invalid('Specify both a target and preserved behavior in the Case.');
  const target=request.target??(item.target==='*'?ports.instructionTarget(request.agent):item.target);
  if (item.target!=='*'&&item.target!==target) throw invalid('The target must match the selected Case.');
  const definition=request.suiteId?ports.assets.readSuiteDefinition(project,request.suiteId):undefined;
  const suite=definition && {id:definition.id,revision:definition.revision};
  const caseSettings=new Map(request.caseSettings?.map(setting=>[setting.caseId,setting]));
  const ids=new Set([item.caseId,...(definition?.caseIds??caseSettings.keys())]);
  if (ids.size>64 || caseSettings.size!==(request.caseSettings?.length??0) || [...caseSettings.keys()].some(id=>!ids.has(id)))
    throw invalid('Use distinct Case settings within the selected Suite.');
  const cases=Array.from(ids,caseId=>{
    const c=all.find(row=>row.caseId===caseId);
    if (!c || c.status!=='active'||ports.assets.caseHealth(c).health!=='ready') throw new CoreError('CASE_STALE','Select active, current validation Cases.');
    if (c.caseType!=='task'||!c.criteria||!c.prompt||c.target!=='*'&&c.target!==target)
      throw invalid('Select task Cases for the same Harness target.');
    for (const rule of c.criteria) validateCriterion(rule,target);
    const setting=caseSettings.get(caseId);
    const purpose=setting?.purpose??(caseId===item.caseId?'improve' as const:'preserve' as const);
    if (caseId===item.caseId && purpose!=='improve') throw invalid('The primary Case must be an improvement target.');
    return {caseId,title:c.title,revision:c.revision,purpose,repetitions:setting?.repetitions??request.repetitions??1,
      threshold:setting?.threshold??0};
  });
  const priority=request.priority;
  if (priority && (new Set(priority).size!==priority.length || priority.some(id=>!cases.some(c=>c.caseId===id&&c.purpose==='improve'))))
    throw invalid('Priorities must name distinct improvement targets.');
  ports.assets.freezeCases(project,cases.map(c=>({...c,status:'active'})),suite);
  const validation = {suite,cases,priority};
  const {agent,model,reviewerModel,improverModel,improverSource,goal,maxRounds=1,maxSessions=12,timeoutMs=300000}=request;
  return planExploration(storage,{action:'improvement_plan',mode:'baseline',project,target,agent,model,reviewerModel,reviewerAgent:request.reviewerAgent,...settings(request),reviewerEffort:request.reviewerEffort,reviewerSpeed:request.reviewerSpeed,
    inspection:request.inspection,taskKey:request.taskKey??item.caseId,lessons:request.lessons,
    prompt:item.prompt,files:item.inputs.map(input=>input.path),criteria:item.criteria,blind:item.blind,
    exploration:{improverAgent:request.improverAgent,findings:request.findings,goal,preserve:preserve.join(', '),directions:['invariant'],maxRounds,maxSessions,timeoutMs,improverModel,improverEffort:request.improverEffort,improverSpeed:request.improverSpeed,improverSource}},
    {...ports,trial:{...ports.trial,fixture:item}},signal,evaluate,validation);
}

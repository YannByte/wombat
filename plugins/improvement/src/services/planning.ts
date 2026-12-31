import type {ImprovementStorage} from '../storage.js';
import type { EvaluateTask } from '@wombat/evaluation';
import { CoreError, type Command } from '../contracts.js';
import {settings} from '@wombat/runtime';
import { checkProbeBudget, planExploration, methodPlan, type ImprovementPorts, type TrialPlan } from './plan-exploration.js';
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
export async function planImprovement(storage:ImprovementStorage, request:Extract<Command,{action:'improvement_plan'}>,
  ports:ImprovementPorts,signal:AbortSignal,evaluate:EvaluateTask) {
  if ('mode' in request) return planExploration(storage,request,ports,signal,evaluate);
  const project=storage.files.projectRoot(request.project);
  const all=ports.assets.caseSnapshot(project);
  const item=all.find(row=>row.caseId===request.caseId);
  if (!item||item.revision!==request.revision||item.status!=='active'||ports.assets.caseHealth(item).health!=='ready')
    throw new CoreError('CASE_STALE','Select a current, active Case.');
  const baseline=casePlan(request,item,ports.layout.instructionTarget(request.agent));
  ports.assets.freezeCases(project,[item]);
  return planExploration(storage,baseline,{...ports,trial:{...ports.trial,fixture:item}},signal,evaluate,request.paths);
}

type CaseRequest=Extract<Command,{action:'improvement_plan';caseId:string}>;
type SavedCase=ReturnType<ImprovementPorts['assets']['caseSnapshot']>[number];

function casePlan(request:CaseRequest,item:SavedCase,defaultTarget:string) {
  const project=item.project;
  if (item.caseType!=='task'||!item.prompt||!item.criteria) throw invalid('Select a task with acceptance criteria.');
  const preserve=item.criteria.filter(rule=>rule.mandatory!==false && rule.purpose==='preserve').map(rule=>rule.id);
  if (!preserve.length || !item.criteria.some(rule=>rule.mandatory!==false && rule.purpose==='improve'))
    throw new CoreError('INVALID_ARGUMENT','Specify both a target and preserved behavior in the Case.',{field:'improvementCriteria'});
  const target=item.target==='*'?defaultTarget:item.target;
  const {agent,model,reviewerModel,improverModel,improverSource,goal,maxSessions=24,timeoutMs=300000}=request;
  return {action:'improvement_plan',mode:'baseline',project,target,agent,model,reviewerModel,reviewerAgent:request.reviewerAgent,...settings(request),reviewerEffort:request.reviewerEffort,reviewerSpeed:request.reviewerSpeed,
    trialTimeoutMs:request.trialTimeoutMs,taskKey:request.taskKey??item.caseId,lessons:request.lessons,
    requires:item.requires,prompt:item.prompt,source:item.provenance?.source,files:item.inputs.map(input=>input.path),criteria:item.criteria,blind:item.blind,
    exploration:{reuse:request.reuse,reuseBaseline:request.reuseBaseline,improverAgent:request.improverAgent,goal,preserve:preserve.join(', '),options:request.options,currentRoles:request.currentRoles,steps:request.steps,maxSessions,timeoutMs,improverModel,improverEffort:request.improverEffort,improverSpeed:request.improverSpeed,improverSource}} satisfies TrialPlan;
}

// Preview only the requested work. Reuse credits depend on a verified frozen
// run, so an unverified reference must not cause a false budget rejection.
export function previewImprovement(request:CaseRequest,item:SavedCase,defaultTarget:string,method:ImprovementPorts['method']) {
  const baseline=casePlan(request,item,defaultTarget);
  const {estimate,preview,probeOnly,deliveryRoles}=methodPlan(method,baseline,item);
  const {maxSessions,timeoutMs}=baseline.exploration;
  const reuse=!!(request.reuse||request.reuseBaseline);
  if (!reuse) checkProbeBudget(probeOnly,deliveryRoles,estimate.sessions,maxSessions);
  return {target:baseline.target,inputs:baseline.files,criteria:baseline.criteria.map(rule=>rule.id),
    maxSessions,timeoutMs,mode:preview?.mode,estimated:reuse?undefined:estimate.sessions};
}

import type {ImprovementStorage} from '../storage.js';
import type { EvaluateTask } from '@wombat/evaluation';
import { CoreError, type Command } from '@wombat/protocol/contracts';
import {settings} from '@wombat/runtime';
import { validateCriterion } from '@wombat/workspace';
import { planExploration, type ImprovementPorts } from './plan-exploration.js';
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
export async function planImprovement(storage:ImprovementStorage, request:Extract<Command,{action:'improvement_plan'}>,
  ports:ImprovementPorts,signal:AbortSignal,evaluate:EvaluateTask) {
  if ('mode' in request) return planExploration(storage,request,ports,signal,evaluate);
  const project=storage.files.projectRoot(request.project);
  const all=ports.assets.caseSnapshot(project);
  const item=all.find(row=>row.caseId===request.caseId);
  if (!item||item.revision!==request.revision||item.status!=='active'||ports.assets.caseHealth(item).health!=='ready')
    throw new CoreError('CASE_STALE','Select a current, active Case.');
  if (item.caseType!=='task'||!item.prompt||!item.criteria) throw invalid('Select a task with acceptance criteria.');
  const preserve=item.criteria.filter(rule=>rule.mandatory!==false && rule.purpose==='preserve').map(rule=>rule.id);
  if (!preserve.length || !item.criteria.some(rule=>rule.mandatory!==false && rule.purpose==='improve'))
    throw invalid('Specify both a target and preserved behavior in the Case.');
  const target=request.target??(item.target==='*'?ports.layout.instructionTarget(request.agent):item.target);
  if (item.target!=='*'&&item.target!==target) throw invalid('The target must match the selected Case.');
  ports.assets.freezeCases(project,[item]);
  const {agent,model,reviewerModel,improverModel,improverSource,goal,maxSessions=24,timeoutMs=300000}=request;
  return planExploration(storage,{action:'improvement_plan',mode:'baseline',project,target,companions:request.companions,agent,model,reviewerModel,reviewerAgent:request.reviewerAgent,...settings(request),reviewerEffort:request.reviewerEffort,reviewerSpeed:request.reviewerSpeed,
    trialTimeoutMs:request.trialTimeoutMs,staticCheck:request.staticCheck,taskKey:request.taskKey??item.caseId,lessons:request.lessons,
    requires:item.requires,prompt:item.prompt,source:item.provenance?.source,files:item.inputs.map(input=>input.path),criteria:item.criteria,blind:item.blind,
    exploration:{reuse:request.reuse,reuseBaseline:request.reuseBaseline,improverAgent:request.improverAgent,findings:request.findings,goal,preserve:preserve.join(', '),options:request.options,currentRoles:request.currentRoles,steps:request.steps,maxSessions,timeoutMs,improverModel,improverEffort:request.improverEffort,improverSpeed:request.improverSpeed,improverSource}},
    {...ports,trial:{...ports.trial,fixture:item}},signal,evaluate);
}

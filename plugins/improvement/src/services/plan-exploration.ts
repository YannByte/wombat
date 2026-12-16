import {sessionSource} from './advice.js';
import {freezeImprovement,type ImprovementPlan} from './improvement-plan.js';
import {selectAgent,bindingGap,bindReadSession,type ReadAgent} from '@wombat/runtime';
import {type ImprovementStorage} from '../storage.js';
import {type EvaluateTask,type EvaluationOptions} from '@wombat/evaluation';
import {note} from '@wombat/runtime';
import {CoreError, type Command, type EvaluationPlan} from '@wombat/protocol/contracts';

type Plan=Pick<EvaluationPlan,'agent'|'model'|'effort'|'speed'> & {exploration:ImprovementPlan['budget']};
export type BaselineRequest=Extract<Command,{action:'improvement_plan';mode:'baseline'}>;
import type {WorkspaceService,StaticWorkspaceAgent,LessonResolver} from '@wombat/workspace';

export type ImprovementPorts={
  assets:WorkspaceService['assets'];
  candidateForEvaluation:WorkspaceService['candidateForEvaluation'];
  archivedRevision:WorkspaceService['archivedRevision'];
  instructionTarget:StaticWorkspaceAgent['instructionTarget'];
  lessons:LessonResolver;
  assemblySha256?:string;
  authorize?:import('@wombat/runtime').Authorize;
  trial:EvaluationOptions;
  method:import('../improver.js').Improver;
  advice:import('./advice.js').AdvicePorts;
  improvementSha256:string;
  readAgent?:ReadAgent;
  inspectCandidate?(candidate:{changeId:string;revision:string}):NonNullable<EvaluationOptions['checkProof']>;
  findingForProposal?:(project:string,agent:EvaluationPlan['agent'],ref:{checkId:string;findingId:string})=>{id:string;rule:string;revision:string;subject:string;observation:string};
};
export function proposalFindings(ports:ImprovementPorts,project:string,agent:EvaluationPlan['agent'],budget:ImprovementPlan['budget']) {
  const seen=new Set<string>();
  return budget.findings?.map(ref=>{
    const key=JSON.stringify([ref.checkId,ref.findingId]);
    if (seen.has(key)) throw invalid('Select distinct findings.');
    seen.add(key);
    if (!ports.findingForProposal) throw invalid('Missing check evidence.');
    return ports.findingForProposal(project,agent,ref);
  })??[];
}
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);

export function improverProfile(plan:Plan) {
  const {improverAgent:agent,improverModel:model,improverEffort:effort,improverSpeed:speed}=plan.exploration;
  return selectAgent(plan,{agent,model,effort,speed});
}

export async function bindImprover(storage:ImprovementStorage,readAgent:ReadAgent|undefined,
    plan:Plan,signal:AbortSignal) {
  const id=plan.exploration.improverAgent??plan.agent;
  const provider=readAgent?.(id);
  if (!provider?.reviewFiles) throw new CoreError('CAPABILITY_UNAVAILABLE','The improver needs read-only evidence access.');
  return bindReadSession(storage.files.probe,provider,improverProfile(plan),signal);
}

function discoverLessons(request:Omit<BaselineRequest,'exploration'>,ports:ImprovementPorts) {
  if (request.lessons || !request.taskKey) return request.lessons;
  const {project,target,agent,model,taskKey,criteria}=request;
  const scope={project,target,agent,taskKey};
  const available=ports.assets.confirmedLessons(scope);
  const topics=new Map<string,NonNullable<BaselineRequest['lessons']>[number]|null>();
  for (const {topic,...ref} of available) {
    try {
      ports.lessons({...scope,model,criteria,lessons:[ref]},false);
      // A conflict requires an explicit choice. Never choose by file order.
      topics.set(topic,topics.has(topic)?null:ref);
    } catch (error) {
      if (!(error instanceof CoreError) || error.code!=='LESSON_UNAVAILABLE') throw error;
    }
  }
  const lessons=[...topics.values()].filter(ref=>ref!==null);
  if (lessons.length>4) throw invalid('Choose up to four applicable lesson revisions for this exploration.');
  return lessons.length?lessons:undefined;
}

export async function planExploration(storage:ImprovementStorage,request:Omit<BaselineRequest,'exploration'> & {exploration:ImprovementPlan['budget']}, ports:ImprovementPorts, signal:AbortSignal,
  evaluate:EvaluateTask, validation?:ImprovementPlan['validation']) {
  const {exploration:settings,...trial}=request;
  if (!settings || !ports.method.task) throw invalid('Choose a task method and supply an exploration budget.');
  const {options,steps,probeOnly,blind,deliveryRoles,sessions}=ports.method.task.plan(structuredClone(settings));
  const exploration={...settings,steps:settings.steps??steps,options:structuredClone(options)};
  if (new Set(sessions).size!==sessions.length || sessions.some(role=>!note(role)) ||
      settings.currentRoles?.some(role=>!sessions.includes(role)) ||
      new Set(deliveryRoles).size!==deliveryRoles.length || deliveryRoles.some(role=>!note(role)))
    throw invalid('The selected method has inconsistent role bindings.');
  if (sessions.length && !ports.method.task.instructions)
    throw invalid('An advice session requires method instructions.');
  const isolated=sessions.some(role=>sessionSource(exploration,role)==='isolated');
  if (!isolated && (exploration.improverAgent!==undefined||exploration.improverModel!==undefined||exploration.improverEffort!==undefined||exploration.improverSpeed!==undefined))
    throw invalid('Omit the improver profile when the method needs no isolated session.');
  if (exploration.deliveryChecks!==undefined && !note(exploration.deliveryChecks)) throw invalid('Supply public delivery checks on one line.');
  if (exploration.improverModel!==undefined&&!note(exploration.improverModel) || !note(exploration.goal) || !note(exploration.preserve) ||
      !request.criteria.some(item => item.mandatory!==false && item.purpose === 'improve') || !request.criteria.some(item => item.mandatory!==false && item.purpose === 'preserve'))
    throw invalid('Specify the improvement goal, protected behavior and required checks.');
  const trialTimeoutMs=request.trialTimeoutMs??30000;
  const maxSessions=request.maxSessions??exploration.maxSessions;
  if (maxSessions>exploration.maxSessions || exploration.timeoutMs<trialTimeoutMs ||
      maxSessions<(!probeOnly && request.criteria.some(rule=>rule.kind==='content')?3:1))
    throw invalid('Reserve time and sessions for the baseline and its reviews within the approved budget.');
  if (request.taskKey!==undefined && (!note(request.taskKey) || request.taskKey.trim()!==request.taskKey))
    throw invalid('Choose an exact task key.');
  proposalFindings(ports,request.project,request.agent,exploration);
  const lessons=discoverLessons(request,ports);
  const profile={...request,exploration};
  const selected=isolated?improverProfile(profile):undefined;
  const budget=selected?{...exploration,improverAgent:selected.agent,improverModel:selected.model,
    improverEffort:selected.effort,improverSpeed:selected.speed}:exploration;
  let sessionBinding:string|undefined;
  let improverGap:string|undefined;
  try {
    if (isolated) sessionBinding=(await bindImprover(storage,ports.readAgent,profile,signal))?.fingerprint;
  } catch (error) {
    improverGap=bindingGap(error,signal);
  }
  const fixtures=validation?.cases.map(item=>ports.assets.frozenCase(request.project,item,validation.suite))??[];
  const reviews={
    content:fixtures.some(f=>f.criteria?.some(c=>c.kind==='content')),
    blind:blind || fixtures.some(f=>!!f.blind),
  };
  const contextSha256=freezeImprovement(storage,request.project,{method:ports.method.id,deliveryRoles,sessions,budget,validation,sessionBinding,improverGap,assemblySha256:ports.improvementSha256});
  return evaluate({...trial,action:'evaluation_plan',maxSessions,lessons}, {
    ...ports.trial,probeOnly:probeOnly||undefined,reviews,prerequisiteGap:improverGap,timeLimitMs:exploration.timeoutMs,
    contextSha256,
  },signal);
}

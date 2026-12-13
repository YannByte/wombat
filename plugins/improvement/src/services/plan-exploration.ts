import {freezeImprovement,type ImprovementPlan} from './improvement-plan.js';
import {selectAgent,bindingGap,bindReadSession,type ReadAgent} from '@wombat/runtime';
import {type ImprovementStorage} from '../storage.js';
import {type EvaluateTask,type EvaluationOptions} from '@wombat/evaluation';
import {note} from '@wombat/runtime';
import {CoreError, type Command, type EvaluationPlan} from '@wombat/protocol/contracts';

type Plan=Pick<EvaluationPlan,'agent'|'model'|'effort'|'speed'> & {exploration:ImprovementPlan['budget']};
export type BaselineRequest=Extract<Command,{action:'improvement_plan';mode:'baseline'}>;
import type {WorkspaceService,StaticWorkspaceAgent,LessonResolver} from '@wombat/workspace';

export type ImprovementContext={
  assets:WorkspaceService['assets'];
  candidateForEvaluation:WorkspaceService['candidateForEvaluation'];
  archivedRevision:WorkspaceService['archivedRevision'];
  instructionTarget:StaticWorkspaceAgent['instructionTarget'];
  lessons:LessonResolver;
  assemblySha256?:string;
  authorize?:import('@wombat/runtime').Authorize;
  trial:EvaluationOptions;
  improvementSha256:string;
  readAgent?:ReadAgent;
  inspectCandidate?(candidate:{changeId:string;revision:string}):NonNullable<EvaluationOptions['inspectionProof']>;
  findingForProposal?:import('@wombat/inspection').FindingReader;
};
export function proposalFindings(ports:ImprovementContext,project:string,agent:EvaluationPlan['agent'],budget:ImprovementPlan['budget']) {
  const seen=new Set<string>();
  return budget.findings?.map(ref=>{
    const key=JSON.stringify([ref.checkId,ref.findingId]);
    if (seen.has(key)) throw invalid('Select distinct inspection findings.');
    seen.add(key);
    if (!ports.findingForProposal) throw invalid('Missing inspection evidence.');
    return ports.findingForProposal(project,agent,ref);
  })??[];
}
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);

export function proposer(plan:Plan) {
  const {improverAgent:agent,improverModel:model,improverEffort:effort,improverSpeed:speed}=plan.exploration;
  return selectAgent(plan,{agent,model,effort,speed});
}

export async function bindProposer(storage:ImprovementStorage,readAgent:ReadAgent|undefined,
    plan:Plan,signal:AbortSignal) {
  if (plan.exploration.improverSource==='current') return;
  const id=plan.exploration.improverAgent??plan.agent;
  return bindReadSession(storage.files.probe,readAgent?.(id),proposer(plan),signal);
}

function discoverLessons(request:BaselineRequest,ports:ImprovementContext) {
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

export async function planExploration(storage:ImprovementStorage,request:BaselineRequest, ports:ImprovementContext, signal:AbortSignal,
  evaluate:EvaluateTask, validation?:ImprovementPlan['validation']) {
  const {exploration,...trial}=request;
  if (!exploration) throw invalid('Supply an exploration budget.');
  if (exploration.improverSource==='current' && (exploration.improverAgent!==undefined||exploration.improverModel!==undefined||exploration.improverEffort!==undefined||exploration.improverSpeed!==undefined||exploration.directions.length!==1))
    throw invalid('Use a single direction and omit the proposal model for a current-session proposal.');
  if (exploration.improverModel!==undefined&&!note(exploration.improverModel) || !note(exploration.goal) || !note(exploration.preserve) ||
      !request.criteria.some(item => item.purpose === 'improve') || !request.criteria.some(item => item.purpose === 'preserve') ||
      (exploration.directions.includes('domain-specific') && !request.source?.line)) {
    throw invalid('Exploration requires improvement and preservation criteria. Cite a correction line for domain-specific proposals.');
  }
  const trialTimeoutMs=request.trialTimeoutMs??30000;
  const maxSessions=request.maxSessions??exploration.maxSessions;
  if (maxSessions>exploration.maxSessions || exploration.timeoutMs<trialTimeoutMs ||
      maxSessions<(request.criteria.some(rule=>rule.kind==='content')?3:1))
    throw invalid('Reserve time and sessions for the baseline and its reviews within the approved budget.');
  if (request.taskKey!==undefined && (!note(request.taskKey) || request.taskKey.trim()!==request.taskKey))
    throw invalid('Choose an exact task key.');
  proposalFindings(ports,request.project,request.agent,exploration);
  const lessons=discoverLessons(request,ports);
  const profile={...request,exploration};
  const selected=exploration.improverSource==='current'?undefined:proposer(profile);
  const budget=selected?{...exploration,improverAgent:selected.agent,improverModel:selected.model,
    improverEffort:selected.effort,improverSpeed:selected.speed}:exploration;
  let proposerBinding:string|undefined;
  let improverGap:string|undefined;
  try {
    proposerBinding=(await bindProposer(storage,ports.readAgent,profile,signal))?.fingerprint;
  } catch (error) {
    improverGap=bindingGap(error,signal);
  }
  const fixtures=validation?.cases.map(item=>ports.assets.frozenCase(request.project,item,validation.suite))??[];
  const reviews={
    content:fixtures.some(f=>f.criteria?.some(c=>c.kind==='content')),
    blind:fixtures.some(f=>!!f.blind),
  };
  const contextSha256=freezeImprovement(storage,request.project,{budget,validation,proposerBinding,improverGap,assemblySha256:ports.improvementSha256});
  return evaluate({...trial,action:'evaluation_plan',maxSessions,lessons}, {
    ...ports.trial,reviews,prerequisiteGap:improverGap,timeLimitMs:exploration.timeoutMs,
    contextSha256,
  },signal);
}

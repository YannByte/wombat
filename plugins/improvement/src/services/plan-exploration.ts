import {freezeImprovement,type ImprovementPlan} from './improvement-plan.js';
import {bindReadSession,type ReadHost} from '@wombat/runtime';
import {type ImprovementStorage} from '../storage.js';
import {type EvaluateTask,type EvaluationOptions} from '@wombat/evaluation';
import {note} from '@wombat/runtime';
import {CoreError, type Command, type EvaluationPlan} from '@wombat/protocol/contracts';

type Plan=Pick<EvaluationPlan,'model'|'effort'|'speed'> & {exploration:ImprovementPlan['budget']};
export type BaselineRequest=Extract<Command,{action:'improvement_plan';mode:'baseline'}>;
import type {WorkspaceService,StaticWorkspaceHost,LessonResolver} from '@wombat/workspace';

export type ImprovementContext={
  assets:WorkspaceService['assets'];
  candidateForEvaluation:WorkspaceService['candidateForEvaluation'];
  archivedRevision:WorkspaceService['archivedRevision'];
  instructionTarget:StaticWorkspaceHost['instructionTarget'];
  lessons:LessonResolver;
  assemblySha256?:string;
  authorize?:import('@wombat/runtime').Authorize;
  trial:EvaluationOptions;
  improvementSha256:string;
  readHost?:ReadHost;
  inspectCandidate?(candidate:{changeId:string;revision:string}):NonNullable<EvaluationOptions['inspectionProof']>;
  findingForProposal?:import('@wombat/inspection').FindingReader;
};
export function proposalFindings(ports:ImprovementContext,project:string,host:EvaluationPlan['host'],budget:ImprovementPlan['budget']) {
  const seen=new Set<string>();
  return budget.findings?.map(ref=>{
    const key=JSON.stringify([ref.checkId,ref.findingId]);
    if (seen.has(key)) throw invalid('Select distinct inspection findings.');
    seen.add(key);
    if (!ports.findingForProposal) throw invalid('Missing inspection evidence.');
    return ports.findingForProposal(project,host,ref);
  })??[];
}
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);

export function proposer(plan:Plan) {
  return {model:plan.exploration?.proposerModel??plan.model,
    effort:plan.exploration?.proposerEffort??plan.effort,speed:plan.speed};
}

export async function bindProposer(storage:ImprovementStorage,readHost:ReadHost|undefined,
    plan:Plan & Pick<EvaluationPlan,'host'>,signal:AbortSignal) {
  if (plan.exploration.proposerSource==='current') return;
  const id=plan.exploration.proposerHost??plan.host;
  return bindReadSession(storage.files.probe,readHost?.(id),proposer(plan),signal);
}

function discoverLessons(request:BaselineRequest,ports:ImprovementContext) {
  if (request.lessons || !request.taskKey) return request.lessons;
  const {project,target,host,model,taskKey,criteria}=request;
  const scope={project,target,host,taskKey};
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
  if (exploration.proposerSource==='current' && (exploration.proposerHost!==undefined||exploration.proposerModel!==undefined||exploration.proposerEffort!==undefined||exploration.directions.length!==1))
    throw invalid('Use a single direction and omit the proposal model for a current-session proposal.');
  if (exploration.proposerModel!==undefined&&!note(exploration.proposerModel) || !note(exploration.goal) || !note(exploration.preserve) ||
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
  proposalFindings(ports,request.project,request.host,exploration);
  const lessons=discoverLessons(request,ports);
  const profile={...request,exploration};
  const proposerBinding=(await bindProposer(storage,ports.readHost,profile,signal))?.fingerprint;
  const fixtures=validation?.cases.map(item=>ports.assets.frozenCase(request.project,item,validation.suite))??[];
  const reviews={
    content:fixtures.some(f=>f.criteria?.some(c=>c.kind==='content')),
    blind:fixtures.some(f=>!!f.blind),
  };
  const contextSha256=freezeImprovement(storage,request.project,{budget:exploration,validation,proposerBinding,assemblySha256:ports.improvementSha256});
  return evaluate({...trial,action:'evaluation_plan',maxSessions,lessons}, {
    ...ports.trial,reviews, timeLimitMs:exploration.timeoutMs,
    contextSha256,
  },signal);
}

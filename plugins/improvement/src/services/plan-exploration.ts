import {resolveScope,editable,type EditScope} from './edit-scope.js';
import {defaultTrialTimeoutMs,trialCost,requireBudget,sessionBudget} from '@wombat/evaluation';
import type {WorkspaceService,StaticWorkspaceAgent,LessonResolver} from '@wombat/workspace';
import type {ImprovementRequest,FeedbackRef} from '../improver.js';
import {planMethod} from '../engine.js';
import {explorationById} from './lifecycle.js';
import {readProposal} from './proposal.js';
import {sessionSource} from './advice.js';
import {freezeImprovement,type ImprovementPlan} from './improvement-plan.js';
import {fingerprint,selectAgent,bindingGap,bindReadSession,type ReadAgent} from '@wombat/runtime';
import {type ImprovementStorage} from '../storage.js';
import {type EvaluateTask,type EvaluationOptions} from '@wombat/evaluation';
import {note} from '@wombat/runtime';
import {CoreError, type Command, type EvaluationPlan,type ExplorationResult} from '../contracts.js';

type Plan=Pick<EvaluationPlan,'agent'|'model'|'effort'|'speed'> & {exploration:Pick<ImprovementPlan['budget'],'improverAgent'|'improverModel'|'improverSpeed'|'improverEffort'>};
export type BaselineRequest=Extract<Command,{action:'improvement_plan';mode:'baseline'}>;

export type ImprovementPorts={
  assets:WorkspaceService['assets'];
  candidateForEvaluation:WorkspaceService['candidateForEvaluation'];
  archivedRevision:WorkspaceService['archivedRevision'];
  layout:Pick<StaticWorkspaceAgent,'instructionTarget'|'surface'|'directories'>;
  lessons:LessonResolver;
  assemblySha256?:string;
  authorize?:import('@wombat/runtime').Authorize;
  trial:EvaluationOptions;
  method:import('../improver.js').Improver;
  advice:import('./advice.js').AdvicePorts;
  improvementSha256:string;
  readAgent?:ReadAgent;
  inspectCandidate?(candidate:{changeId:string;revision:string}):NonNullable<EvaluationOptions['checkProof']>;
  recheckFinding?(source:{project:string;checkId:string;findingId:string},operation:string,
    revision:{changeId:string;revision:string}):{recheckId:string;passed:boolean};
  issueEvidence?:{id:string;subject:string;observation:string};
  findingForProposal?:(project:string,agent:EvaluationPlan['agent'],ref:{checkId:string;findingId:string})=>{id:string;rule:string;revision:string;subject:string;observation:string};
};
export function proposalFindings(ports:Pick<ImprovementPorts,'findingForProposal'|'issueEvidence'>,project:string,agent:EvaluationPlan['agent'],budget:Pick<ImprovementPlan['budget'],'findings'|'issue'>) {
  if(budget.issue){
    const {diagnosisId,issueId}=budget.issue;
    if(budget.findings||ports.issueEvidence?.id!=='issue/'+diagnosisId+'/'+issueId)
      throw invalid('Select verified behavioral evidence without a static finding.');
    return [ports.issueEvidence];
  }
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
  const topics=new Map<string,{ref:NonNullable<BaselineRequest['lessons']>[number];practice:string}>();
  for (const {topic,...ref} of available) {
    let practice:string;
    try {
      practice=ports.lessons({...scope,model,criteria,lessons:[ref]},false).advice[0].practice;
    } catch (error) {
      if (!(error instanceof CoreError) || error.code!=='LESSON_UNAVAILABLE') throw error;
      continue;
    }
    const previous=topics.get(topic);
    if (previous && previous.practice!==practice)
      throw new CoreError('LESSON_UNAVAILABLE','Choose a confirmed lesson for each conflicting topic.');
    if (!previous || ref.lessonId<previous.ref.lessonId) topics.set(topic,{ref,practice});
  }
  const lessons=[...topics.values()].map(item=>item.ref);
  if (lessons.length>4) throw invalid('Choose up to four applicable lesson revisions for this exploration.');
  return lessons.length?lessons:undefined;
}

export function trialRequest(plan:Pick<EvaluationPlan,'project'|'target'|'lessons'|'companions'> & {source?:{path:string;line?:number}},
    settings:ImprovementPlan['budget'],baseline?:ExplorationResult['baseline'],
    fixture?:Pick<ReturnType<WorkspaceService['assets']['frozenCase']>,'caseId'|'revision'|'provenance'|'inputs'>,scope?:EditScope):ImprovementRequest {
  const provenance=fixture?.provenance;
  const {goal,preserve,steps,maxSessions,timeoutMs}=settings;
  const feedback:FeedbackRef[]=[];
  if (baseline) feedback.push({kind:'evaluation',ref:baseline});
  if (provenance?.taskId) feedback.push({kind:'execution',ref:{taskId:provenance.taskId}});
  if (provenance?.trial) feedback.push({kind:'evaluation',ref:provenance.trial});
  // Only the inputs selected for this frozen Case, never its source task's other materials.
  if (fixture) for (const {path,sha256} of fixture.inputs)
    feedback.push({kind:'artifact',ref:{caseId:fixture.caseId,revision:fixture.revision,path,sha256}});
  if (plan.source) feedback.push({kind:'correction',ref:{path:plan.source.path,line:plan.source.line}});
  for (const ref of settings.findings??[]) feedback.push({kind:'finding',ref});
  return structuredClone({workspace:plan.project,target:plan.target,goal:{description:goal,preserve},
    scope:{editable:scope?editable(scope):[plan.target,...plan.companions??[]]},feedback,lessons:plan.lessons??[],verification:'behavioral',budget:{steps,maxSessions,timeoutMs}});
}

export async function planExploration(storage:ImprovementStorage,request:Omit<BaselineRequest,'exploration'> & {exploration:ImprovementPlan['budget']}, ports:ImprovementPorts, signal:AbortSignal,
  evaluate:EvaluateTask,paths?:string[]) {
  const {exploration:settings,...trial}=request;
  if (!settings) throw invalid('Choose a task method and supply an exploration budget.');
  const lessons=discoverLessons(request,ports);
  const primary=ports.trial.fixture && ports.assets.frozenCase(request.project,ports.trial.fixture);
  const findings=proposalFindings(ports,request.project,request.agent,settings);
  const prior=settings.reuse?explorationById(storage,request.project,settings.reuse):undefined;
  if ((paths || prior?.preview?.editScope) && request.companions) throw invalid('Choose one edit scope.');
  if (paths && !ports.method.selectFiles) throw invalid('The method cannot select files.');
  const frozen=prior?.preview?.editScope;
  const resolved=ports.method.selectFiles && (primary || paths || frozen) && !request.companions?
    resolveScope(ports.assets,ports.method,{...trial,goal:settings.goal,paths},
      [...findings.map(f=>f.subject),...primary?.inputs.map(f=>f.path)??[]],frozen):undefined;
  if (resolved) trial.companions=resolved.companions;
  const editScope=resolved?.editScope;
  const pair=(item:Pick<typeof request,'criteria'|'blind'>)=>
    2*(1+Number(item.criteria.some(c=>c.kind==='content')))+Number(!!item.blind);
  const costs={
    pair:pair(request),currentRoles:settings.currentRoles??[],currentByDefault:settings.improverSource==='current',
  };
  const {options,steps,probeOnly,blind,deliveryRoles,roles:sessions,capabilities,estimate,verification,preview}=
    planMethod(ports.method,{...trialRequest({...trial,lessons},settings,undefined,primary,editScope),costs},settings.options);
  if (preview && editScope) preview.editScope=editScope;
  if (capabilities.includes('check.recheck') && (!settings.findings?.length || !ports.recheckFinding))
    throw new CoreError('CAPABILITY_UNAVAILABLE','Select findings and bind Rules for candidate rechecks.');
  if (capabilities.includes('evidence.correction')) {
    const project=storage.files.projectRoot(request.project);
    const source=ports.assets.sourceIdentity(request,project);
    if (!source) throw invalid('Select a correction for the requested method.');
    ports.assets.correctionText(project,source);
  }
  const exploration={...settings,steps:settings.steps??steps,options:structuredClone(options)};
  if (settings.currentRoles?.some(role=>!sessions.includes(role)))
    throw invalid('The selected method has inconsistent role bindings.');
  const isolated=sessions.some(role=>sessionSource(exploration,role)==='isolated');
  if (!isolated && (exploration.improverAgent!==undefined||exploration.improverModel!==undefined||exploration.improverEffort!==undefined||exploration.improverSpeed!==undefined))
    throw invalid('Omit the improver profile when the method needs no isolated session.');
  if (exploration.deliveryChecks!==undefined && !note(exploration.deliveryChecks)) throw invalid('Supply public delivery checks on one line.');
  if (exploration.improverModel!==undefined&&!note(exploration.improverModel) || !note(exploration.goal) || !note(exploration.preserve) ||
      !request.criteria.some(item => item.mandatory!==false && item.purpose === 'improve') || !request.criteria.some(item => item.mandatory!==false && item.purpose === 'preserve'))
    throw invalid('Specify the improvement goal, protected behavior and required checks.');
  const trialTimeoutMs=request.trialTimeoutMs??Math.min(defaultTrialTimeoutMs,exploration.timeoutMs,request.runTimeoutMs??Infinity);
  const maxSessions=request.maxSessions??exploration.maxSessions;
  const {minimum}=trialCost(1,!probeOnly && request.criteria.some(rule=>rule.kind==='content'),false);
  requireBudget(sessionBudget(minimum,estimate.sessions,maxSessions));
  if (maxSessions>exploration.maxSessions || exploration.timeoutMs<trialTimeoutMs)
    throw invalid('Reserve time and sessions for the baseline and its reviews within the session budget.');
  if (request.taskKey!==undefined && (!note(request.taskKey) || request.taskKey.trim()!==request.taskKey))
    throw invalid('Choose an exact task key.');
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
  const reviews={content:false,blind};
  if (budget.reuse && (!prior||prior.status!=='stopped'||prior.kind==='improvement' && !('proposalId' in prior.source)))
    throw invalid('Select a completed exploration in this workspace.');
  if (prior?.kind==='exploration' && budget.reuseBaseline) throw invalid('Select one source for reuse.');
  const reuseBaseline=prior?.kind==='exploration'?prior.baseline:budget.reuseBaseline;
  if (reuseBaseline) estimate.sessions--;
  // When the caller explicitly pins an existing edit for a single probe,
  // the new baseline is comparison-only. Additional feedback requires fresh advice.
  let reuseProposal:string|undefined;
  if (prior?.kind==='improvement' && prior.decision==='review' && preview?.direction && probeOnly &&
      !deliveryRoles.length && !lessons?.length && !primary?.provenance?.taskId) {
    const {project,target,agent}=request;
    const saved=readProposal(storage,project,prior.explorationId);
    const correction=ports.assets.sourceIdentity(request,project);
    const asset=resolved?.asset??ports.assets.baselineSnapshot(project,target);
    const source=sessionSource(budget,sessions[0]);
    const evidenceSha256=fingerprint({asset,editScope:editScope?.sha256,correction,findings,binding:sessionBinding,
      agent,goal:budget.goal,preserve:budget.preserve,source,direction:preview.direction,
      profile:selected,version:ports.layout.surface(agent),method:ports.method.id,revision:ports.method.revision});
    if (saved.evidenceSha256===evidenceSha256 && prior.candidates.length===1) {
      const ref=prior.candidates[0];
      const candidate=ports.candidateForEvaluation(ref.changeId,ref.revision);
      if (candidate.project!==asset.project || candidate.target!==asset.target || candidate.baseline!==asset.baseline ||
          candidate.activationVersion!==1 || candidate.additionalFiles?.some(f=>!editScope || !editable(editScope).includes(f.path) ||
            !asset.additionalFiles?.some(item=>item.path===f.path && item.before===f.before)) ||
          editScope && !editable(editScope).includes(target) && candidate.candidate!==(asset.baseline??'')) throw invalid('The pinned candidate changed.');
      reuseProposal=fingerprint([saved.evidenceSha256,prior]);
      estimate.sessions-=Number(source==='isolated');
    }
  }
  if (prior?.kind==='exploration') {
    const priorBudget=prior.budget;
    const common=(b:ImprovementPlan['budget'])=>fingerprint([b.goal,b.preserve,b.findings,b.issue,b.improverAgent,b.improverModel,b.improverSpeed,b.improverEffort,b.improverSource,b.currentRoles]);
    if (prior.method===ports.method.id && prior.methodRevision===ports.method.revision &&
        (budget.steps??1)===1 && (priorBudget.steps??1)===1 && common(priorBudget)===common(budget)) {
      const committed=prior.batches[0];
      if (committed?.completed) for (const item of committed.attempts) {
        if (!('revision' in item) || !item.proposalSha256 || !item.metadata ||
            preview?.direction && preview.direction!==item.metadata.direction) continue;
        estimate.sessions-=Number(item.source==='isolated')+Number(!!item.probe);
      }
    }
  }
  if (preview) preview.sessions=estimate.sessions;
  if (probeOnly && !deliveryRoles.length) requireBudget(sessionBudget(estimate.sessions,estimate.sessions,maxSessions));
  const contextSha256=freezeImprovement(storage,request.project,{method:ports.method.id,methodRevision:ports.method.revision,reuseBaseline,reuseProposal,capabilities,estimate,verification,preview,deliveryRoles,sessions,budget,sessionBinding,improverGap,assemblySha256:ports.improvementSha256});
  return evaluate({...trial,action:'evaluation_plan',maxSessions,lessons}, {
    ...ports.trial,reuseBaseline,probeOnly:probeOnly||undefined,reviews,prerequisiteGap:improverGap,timeLimitMs:exploration.timeoutMs,
    contextSha256,
  },signal);
}

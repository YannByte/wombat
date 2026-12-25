import {caseDesign,suiteDesign} from './design.js';
import {requireEvaluator} from '../ports/evaluator.js';
import type {EvaluationFiles} from '../storage.js';
import {skillRowUsage,taskRowUsage,suiteUsage} from './trial-usage.js';
import type {EvaluationStorage} from '../storage.js';
import {suiteLimits,evaluationBudget,requireBudget,trialCost} from '../session-budget.js';
import {reviewer} from './model-settings.js';
import {settings} from '@wombat/runtime';
import {requestControl,watchCancellation} from './run-control.js';
import {allocate, available, digest, heartbeat, settle} from '@wombat/runtime';
import {
  CoreError, type Command, type EvaluationCase, type EvaluationTrial, type EvaluationRun, type SkillEvaluation,
  type SuiteResult, type SuiteRow,
} from '../contracts.js';
import {
  outsideProject, type StaticWorkspaceAgent, validateCriterion,
} from '@wombat/workspace';
import {blindOutcome,taskPair,skillPair} from './samples.js';
import {summarizeSuite} from './summary.js';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { baselineKey, type EvaluationPorts } from './task-plan.js';
import { artifactsIntact } from './task-files.js';
import { evaluateSkill } from './skill.js';
import { evaluationAction } from './task-run.js';
import { fingerprints, verifiedOverlay, overlay } from './overlay.js';
import { openSuite, saveSuite } from './suite-record.js';
import { readEvaluation } from './records.js';
import { skillRecord } from './case-source.js';

type SuitePorts=EvaluationPorts & {
  openSkill?:import('../trial/skill-port.js').SkillProbeFactory;
  staticAgent:StaticWorkspaceAgent;
  skill(agent:SuiteResult['agent']):boolean;
};
type Request=Exclude<Extract<Command,{action:`suite_${string}`}>,{action:"suite_create"|"suite_summarize"}>;
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
function binding(io:EvaluationFiles, s:SuiteResult,target:string,ports:Pick<EvaluationPorts,'candidate'|'assets'>) {
  const candidate=s.changeId && s.revision?ports.candidate(s.changeId,s.revision):ports.assets.baselineSnapshot(s.project,target);
  if (candidate.project!==s.project || candidate.target.replaceAll('\\','/')!==target) throw invalid('Candidate scope mismatch.');
  return {candidate,hash:digest(JSON.stringify([target,candidate.baseline,candidate.activationVersion,s.revision]))};
}
type CaseFacts={
  agent:SuiteResult['agent'];staticAgent:StaticWorkspaceAgent;task:boolean;skill:boolean;
};

function caseEstimate(item:EvaluationCase,stalePaths:readonly string[],facts:CaseFacts,options:{
  pairing:import('../ports/evaluator.js').SuiteDesign['pairing'];selected?:string;supported?:boolean;overlayFiles?:number;
}) {
  const {agent}=facts;
  const {pairing,selected,supported=true,overlayFiles=0}=options;
  const target=item.target==='*'?selected??(facts.staticAgent.instructionTarget(agent)):item.target;
  const skill=item.caseType==='skill_trigger';
  let reason:string|undefined;
  if (stalePaths.length) reason='CASE_STALE';
  else if (!supported || overlayFiles && skill) reason='OVERLAY_UNAVAILABLE';
  else if (!facts.staticAgent.matchesLayout(agent,target)) reason='AGENT_LAYOUT_MISMATCH';
  else if (skill && !facts.skill || !skill && !facts.task) reason='ISOLATED_EXECUTION_UNAVAILABLE';
  for (const rule of item.criteria??[]) validateCriterion(rule,target);
  const sides=pairing==='single'?1:2;
  const plannedChecks=skill?item.probes?.length??0:item.criteria?.filter(rule=>rule.mandatory!==false).length??0;
  const {minimum:minimumSessions,estimated:sessions}=skill?trialCost(sides*plannedChecks,false,false):
    trialCost(sides,!!item.criteria?.some(c=>c.kind==='content'),!!item.blind&&pairing==='harness');
  return {target,reason,plannedChecks,sessions,minimumSessions};
}

export type SuitePreviewInput=Pick<Extract<Request,{action:'suite_plan'}>,
  'agent'|'model'|'maxSessions'|'timeoutMs'|'trialTimeoutMs'|'repetitions'> & {
  cases:import('../contracts.js').CaseResult[];candidate?:{project:string;path:string};
};

function matchesTarget(item:EvaluationCase,selected?:string) {
  return item.status==='active' && (!selected || item.target==='*' || item.target===selected);
}

// The same selection and ordering apply to read-only previews and frozen runs.
function selectedCases(cases:EvaluationCase[],target?:string,ids?:string[],tags?:string[]){
  const items=cases.filter(item=>matchesTarget(item,target)&&(!ids||ids.includes(item.caseId))&&
    tags?.every(tag=>item.tags.includes(tag))!==false);
  if(!items.length||ids&&items.length!==ids.length)
    throw new CoreError('NO_MATCHING_CASES','Select active Cases for the target.',
      {missing:ids?.filter(id=>!items.some(i=>i.caseId===id)),target});
  return ids?items.sort((a,b)=>ids.indexOf(a.caseId)-ids.indexOf(b.caseId)):items;
}

// All facts come from read operations. No snapshot, session or plan is created.
export function previewSuite(input:SuitePreviewInput,method:import('../ports/evaluator.js').Evaluator,facts:CaseFacts) {
  const {cases,model,candidate}=input;
  const changeTarget=candidate?path.relative(candidate.project,candidate.path).split(path.sep).join('/'):undefined;
  const mode='regression';
  const change=changeTarget!==undefined;
  const {pairing}=suiteDesign(method,{mode,change,model});
  let estimated=0;
  const selected=cases.map(result=>result.item??invalidCase());
  function invalidCase():never { throw invalid('Missing saved Case.'); }
  const rows=selectedCases(selected,changeTarget,selected.map(c=>c.caseId)).map(item=>{
    const health=cases.find(c=>c.item?.caseId===item.caseId)?.cases.find(row=>row.caseId===item.caseId);
    if(!health||health.revision!==item.revision)return invalidCase();
    const {target,reason,sessions}=caseEstimate(item,health.stalePaths,facts,{pairing,selected:changeTarget});
    const {repetitions}=caseDesign(method,{mode,caseType:item.caseType,repetitions:input.repetitions});
    if(!reason) estimated+=sessions*repetitions;
    return {caseId:item.caseId,revision:item.revision,title:item.title,target,repetitions,reason};
  });
  return {rows,estimated,...suiteLimits(input)};
}

function plan(transaction: EvaluationStorage, r:Extract<Request,{action:'suite_plan'}>,project:string,ports:SuitePorts) {
  const {agent,mode,model,changeId,revision}=r;
  const {timeoutMs,trialTimeoutMs,maxSessions}=suiteLimits(r);
  const method=requireEvaluator(ports.evaluator);
  const {models,pairing,reduction}=suiteDesign(method,{mode,change:!!changeId,model,
    baselineModel:r.baselineModel,candidateModel:r.candidateModel});
  if (r.reviewerModel!==undefined && (!r.reviewerModel.trim()||/[\x00-\x1f\x7f]/.test(r.reviewerModel))) throw invalid('Choose a fixed reviewer model.');
  if (!!changeId!==!!revision ||
      (mode==='model_upgrade' && changeId) || (mode==='harness_pruning' && !changeId)) throw invalid('Choose matching suite models and revisions.');
  const candidate=changeId && revision?ports.candidate(changeId,revision):undefined;
  if (candidate?.project && candidate.project!==project) throw invalid('Select a change in this project.');
  const selected=r.target??candidate?.target.replaceAll('\\','/');
  if (r.suiteId && (r.caseIds || r.tags)) throw invalid('Select a saved Suite or a Case filter.');
  const definition=r.suiteId?ports.assets.readSuiteDefinition(project,r.suiteId):undefined;
  const caseIds=definition?.caseIds??r.caseIds;
  const items=selectedCases(ports.assets.caseSnapshot(project),selected,caseIds,r.tags);
  const overrides=new Map(r.caseSettings?.map(option=>[option.caseId,option]));
  if (overrides.size!==(r.caseSettings?.length??0) || [...overrides.keys()].some(id=>!items.some(item=>item.caseId===id)))
    throw invalid('Each Case override must refer to one distinct selected Case.');
  const effectiveScope=r.effectiveScope??'workspace';
  const supported=!r.userFiles?.length || ports.staticAgent.supportsOverlay(agent);
  const userFiles=supported?fingerprints(overlay(transaction.files, ports.staticAgent,agent,effectiveScope,r.userFiles)):[];
  const review=reviewer({...r,model:models[0]});
  const s:SuiteResult={kind:'suite',needs:{task:false,skill:false,content:false,blind:false},methodSha256:ports.methodSha256,reduction,...settings(r),reviewerAgent:review.agent,reviewerEffort:review.effort,reviewerSpeed:review.speed,reviewerModel:review.model,assemblySha256:ports.assemblySha256,project,suiteRunId:randomUUID(),agent,mode,models,changeId,revision,effectiveScope,userFiles,
    suite:definition?{id:definition.id,revision:definition.revision}:undefined,
    status:'planned',rows:[],estimatedSessions:0,maxSessions,sessions:0,timeoutMs,trialTimeoutMs,elapsedMs:0};
  for (const item of items) {
    const {caseId,title,caseType}=item;
    const {stalePaths}=ports.assets.caseHealth(item);
    const {target,reason,plannedChecks,sessions,minimumSessions}=caseEstimate(item,stalePaths,{
      agent,staticAgent:ports.staticAgent,task:!!ports.agent(agent),skill:ports.skill(agent),
    },{pairing,selected,supported,overlayFiles:userFiles.length});
    const bound=reason?undefined:binding(transaction.files, s,target,ports);
    const scopeSha256=bound?.hash??digest(target);
    const setting=overrides.get(caseId);
    const requested=setting?.repetitions??r.repetitions;
    const {metric,repetitions,purpose,threshold}=caseDesign(method,{mode,caseType,repetitions:requested,
      purpose:setting?.purpose,threshold:setting?.threshold});
    for (let repetition=1;repetition<=repetitions;repetition++)
      s.rows.push({caseId,title,target,revision:item.revision,caseType,scopeSha256,sessions,minimumSessions,plannedChecks,status:reason?'skipped':'pending',
        metric,purpose,repetition,repetitions,threshold,reason,stalePaths:stalePaths.length?stalePaths:undefined});
    if (!reason) s.estimatedSessions+=sessions*repetitions;
  }
  if (!ports.agent(agent) && !ports.skill(agent)) {
    s.status='stopped';
    s.reason='ISOLATED_EXECUTION_UNAVAILABLE';
  }
  requireBudget(evaluationBudget(s));
  const included=items.filter(item=>s.rows.some(row=>row.caseId===item.caseId&&row.status==='pending'));
  s.needs={task:included.some(i=>i.caseType!=='skill_trigger'),skill:included.some(i=>i.caseType==='skill_trigger'),
    content:included.some(i=>i.criteria?.some(c=>c.kind==='content')),blind:!!changeId && included.some(i=>!!i.blind)};
  if (s.needs.task) s.interactionSha256=ports.interactionSha256;
  if (s.needs.content||s.needs.blind) {
    if (!ports.role?.(r.reviewerAgent??agent)) throw invalid('Unavailable review agent.');
  }
  s.assemblySha256=ports.plannedAssembly?.(s.needs)??ports.assemblySha256;
  ports.assets.freezeCases(project,s.rows,s.suite);
  return saveSuite(transaction, s);
}

function intact(transaction: EvaluationStorage, row:SuiteRow) {
  try {
    if (row.caseType==='skill_trigger') return !!row.skillEvaluationIds?.every(id=>skillRecord(transaction, id).completed);
    return !!row.trials?.every(ref=>{
      const run=readEvaluation(transaction, ref.evaluationId).runs.find(r=>r.runId===ref.runId);
      return run?.status==='completed' && run.trials.some(t=>t.trialId===ref.trialId) &&
        run.trials.every(t=>artifactsIntact(transaction.files, t));
    });
  } catch {return false;}
}
async function execute(transaction: EvaluationStorage, s:SuiteResult,row:SuiteRow,item:EvaluationCase,ports:SuitePorts,signal:AbortSignal,checkpoint:()=>void) {
  const {project,agent,changeId,revision}=s;
  const trialTimeoutMs=s.trialTimeoutMs??30000; // Frozen before per-trial Suite settings.
  const {candidate,hash}=binding(transaction.files, s,row.target,ports);
  if (hash!==row.scopeSha256) throw new CoreError('CHANGE_CONFLICT','Frozen target changed.');
  const files=item.inputs.map(i=>i.path);
  if (item.caseType==='skill_trigger') {
    const native=ports.skill(agent);
    if (!native || !ports.openSkill) throw new CoreError('ISOLATED_EXECUTION_UNAVAILABLE','No isolated Skill agent.');
    const results:SkillEvaluation[]=[];
    for (const [index,model] of s.models.entries()) {
      const operationId=digest(JSON.stringify([s.suiteRunId,row.caseId,row.repetition,index]));
      const request={action:'skill_evaluate' as const,changeId:changeId??item.caseId,revision:revision??item.revision,agent,model,...settings(s),files,cases:item.probes,timeoutMs:s.timeoutMs};
      const result=await evaluateSkill(transaction, request,changeId?candidate:{...candidate,candidate:candidate.baseline??''},
        ports.staticAgent,ports.openSkill,native,signal,!changeId,item,undefined,operationId,ports.reserveSession,trialTimeoutMs,
        (partial,cursor)=>{
          row.usage=skillRowUsage([...results,partial],!!changeId,cursor);
          row.skillEvaluationIds=[...results,partial].map(r=>r.evaluationId);
        });
      results.push(result);
      row.skillEvaluationIds=results.map(r=>r.evaluationId);
      checkpoint();
    }
    skillPair(s,row,results);
    row.usage=skillRowUsage(results,!!changeId);
    return;
  }
  const scoped={...ports,reserveSession:undefined,parentRun:{kind:'suite' as const,id:s.suiteRunId},reviewerModel:s.reviewerModel??s.models[0],fixture:item};
  const trials:EvaluationTrial[]=[];
  let preference:ReturnType<typeof blindOutcome>|undefined;
  const conditions:string[]=[];
  const runs:EvaluationRun[]=[];
  row.trials=[];
  const children=row.children??=[];
  for (const [index,model] of s.models.entries()) {
    if (signal.aborted) throw new CoreError('CANCELLED','Suite interrupted.');
    let child=children[index];
    const {plan,run:existing}=child
      ?await evaluationAction(transaction, {action:'evaluation_status',evaluationId:child.evaluationId},scoped,signal)
      :await evaluationAction(transaction, {action:'evaluation_plan',operationId:digest(JSON.stringify([s.suiteRunId,row.caseId,row.repetition,index])),agent,model,...settings(s),reviewerAgent:s.reviewerAgent,reviewerEffort:s.reviewerEffort,reviewerSpeed:s.reviewerSpeed,files,requires:item.requires,prompt:item.prompt!,criteria:item.criteria!,
      trialTimeoutMs,blind:item.blind,effectiveScope:s.effectiveScope,userFiles:s.userFiles.map(f=>f.path),
      ...changeId&&revision?{changeId,revision}:{mode:'baseline' as const,project,target:row.target}},scoped,signal);
    row.environmentError=plan.environmentError;
    if (plan.status!=='ready') throw new CoreError(plan.capabilityGap??'EVALUATION_UNAVAILABLE',plan.environmentError??'Blocked trial.');
    if (JSON.stringify(plan.inputs)!==JSON.stringify(item.inputs.map(({fixtureKey,...input})=>input)) ||
      JSON.stringify(plan.userFiles)!==JSON.stringify(s.userFiles) || binding(transaction.files, s,row.target,ports).hash!==hash) {
      throw new CoreError('CASE_STALE','The frozen material changed.');
    }
    if (plan.trialTimeoutMs!==trialTimeoutMs||plan.parentRun?.kind!=='suite'||plan.parentRun.id!==s.suiteRunId||plan.model!==model||plan.effort!==s.effort||plan.speed!==s.speed||
        plan.reviewerAgent!==s.reviewerAgent||plan.reviewerModel!==(s.reviewerModel??s.models[0])||plan.reviewerEffort!==s.reviewerEffort||plan.reviewerSpeed!==s.reviewerSpeed||
        plan.fixture?.revision!==item.revision||plan.fixture.caseId!==item.caseId) throw new CoreError('CHANGE_CONFLICT','Wrong child plan.');
    conditions.push(baselineKey({...plan,model:s.models[0]}));
    const evaluationId=plan.evaluationId;
    if (!child) {
      child={evaluationId,allocated:0,spent:0,closed:false};
      children.push(child);
    }
    const reservations=s.rows.flatMap(r=>r.children??[]);
    const finish=(run:NonNullable<typeof existing>)=>{
      runs[index]=run;
      row.usage=taskRowUsage(runs,s.models.length);
      settle(s,child,run.sessions,run.status==='completed'||run.status==='failed'&&!run.recoverable);
      checkpoint();
    };
    if (existing) finish(existing);
    let run=existing;
    if (!run || run.recoverable) {
      // A retry on the first model must leave room for the second model.
      const remaining=(s.models.length-index-1)*row.minimumSessions/s.models.length;
      const needed=Math.min(plan.maxSessions-child.spent,row.sessions/s.models.length);
      const grant=Math.min(needed-(child.allocated-child.spent),available(s,reservations)-remaining);
      if (grant>0) allocate(s,reservations,child,grant);
      if (child.allocated<=child.spent) throw new CoreError('SESSION_LIMIT','No sessions for a pending task.');
      checkpoint();
      const call=run?{action:'evaluation_resume' as const,evaluationId,runId:run.runId,requestId:'resume-'+run.segmentId}
        :{action:'evaluation_run' as const,evaluationId,requestId:s.suiteRunId};
      run=(await evaluationAction(transaction, call,{...scoped,sessionAllowance:child.allocated},signal)).run;
      if (run) finish(run);
    }
    if (!run || run.status!=='completed') throw new CoreError(run?.reason??'TRIAL_FAILED','Incomplete trial.');
    if (plan.mode==='compare' && plan.blind) preference=blindOutcome(run.blind);
    // Pair evidence by side, independent of the order chosen by the method.
    const completed=[...plan.specs].sort((a,b)=>Number(a.variant==='candidate')-Number(b.variant==='candidate')).map(spec=>run.trials.filter(t=>t.specId===spec.specId).at(-1));
    for (const trial of completed) {
      if (!trial || trial.status!=='completed' || !artifactsIntact(transaction.files, trial))
        throw new CoreError('INVALID_RECORD','A child result is incomplete.');
      trials.push(trial);
      const ref=trial.specId==='baseline'?run.baseline:run.candidate;
      if (!ref||ref.trialId!==trial.trialId) throw new CoreError('INVALID_RECORD','Missing child assessment.');
      row.trials.push(ref);
    }
    checkpoint();
  }
  taskPair(s,row,item.criteria!,trials,conditions,preference);
  row.criteria=trials.at(-1)!.criteria.map(({criterionId,status,mandatory})=>({criterionId,status,...(mandatory===false?{mandatory}:{} )}));
}

export function suiteState(transaction:EvaluationStorage,
  r:Extract<Request,{action:'suite_status'|'suite_pause'|'suite_cancel'|'suite_stop'}>) {
  const project=transaction.files.projectRoot(r.project);
  outsideProject(transaction.files,project);
  if ('segmentId' in r) {
    const {result}=openSuite(transaction, project,r.suiteRunId,undefined,undefined,r.action==='suite_stop'?r.segmentId:undefined);
    if (r.action==='suite_stop' && result.status==='stopped' && result.segmentId===r.segmentId) return result;
    requestControl(project,transaction,r.action,r.segmentId,result.status==='running'?result.segmentId:undefined);
    return result;
  }
  return openSuite(transaction,project,r.suiteRunId).result;
}

export async function suiteAction(transaction: EvaluationStorage, r:Request,ports:SuitePorts,outer?:AbortSignal,progress?:(message:string)=>void) {
  const project=transaction.files.projectRoot(r.project);
  outsideProject(transaction.files, project);
  if (r.action==='suite_plan') return plan(transaction, r,project,ports);
  if (r.action==='suite_status'||'segmentId' in r) return suiteState(transaction,r);
  let executionScopeSha256:string|undefined;
  if (ports.authorize) {
    const {result:plan,requests}=openSuite(transaction, project,r.suiteRunId);
    if (r.action==='suite_resume' && r.continueToken && r.continueToken!==plan.runState?.continueToken) return plan;
    if (!ports.agent(plan.agent) && !ports.skill(plan.agent))
      throw new CoreError('EVALUATION_UNAVAILABLE','This agent only supports static checks.');
    if (plan.assemblySha256!==ports.assemblySha256 || plan.methodSha256!==ports.methodSha256 ||
        plan.needs.task && plan.interactionSha256!==ports.interactionSha256) throw new CoreError('CHANGE_CONFLICT','The suite bindings changed. Create a new plan.');
    const prior=requests?.find(row=>row.id===r.requestId);
    if (!prior && plan.status===(r.action==='suite_run'?'planned':'interrupted')) {
      const {suiteRunId,suite,mode,agent,models,effectiveScope,userFiles,changeId,revision,maxSessions,timeoutMs}=plan;
      const cases=plan.rows.map(({caseId,title,revision,target,scopeSha256,caseType,metric,sessions,minimumSessions,plannedChecks,repetition,repetitions,purpose,threshold})=>
        ({caseId,title,revision,target,scopeSha256,caseType,metric,sessions,minimumSessions,plannedChecks,repetition,repetitions,purpose,threshold}));
      if (r.action==='suite_resume' && !plan.executionScopeSha256) throw invalid('Missing original suite scope.');
      executionScopeSha256=ports.authorize({effects:['model','execute'],project,operation:'suite.run',
    bindings:{models:[...models,plan.reviewerModel],sessions:maxSessions},details:{
        suiteRunId,suite,mode,agent,models,...settings(plan),reviewerAgent:plan.reviewerAgent,reviewerModel:plan.reviewerModel??models[0],reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,effectiveScope,userFiles,changeId,revision,maxSessions,timeoutMs,trialTimeoutMs:plan.trialTimeoutMs,cases,
        permissions:{executor:'isolated task workspace',review:'read-only evidence'},reflection:false,
      }},plan.executionScopeSha256);
    }
  }
  const {result:s,work}=openSuite(transaction, project,r.suiteRunId,r,executionScopeSha256);
  if (!work) return s;
  const {checkpoint,remaining}=work;
  const beat=heartbeat(checkpoint);
  const timer=AbortSignal.timeout(Math.max(1,remaining()));
  const control=watchCancellation(project,transaction,s.segmentId!,undefined,ports.step);
  const cancellation=AbortSignal.any([control.signal,...outer?[outer]:[]]);
  const signal=AbortSignal.any([timer,beat.signal,cancellation]);
  const stop=(reason:string,canResume=false)=>{s.reason=reason;s.status=canResume?'interrupted':'stopped';};
  const reserveSession=()=>{
    control.admit(s.trialTimeoutMs??30000);
    if (s.sessions>=s.maxSessions) throw new CoreError('SESSION_LIMIT','No sessions left.');
    if (signal.aborted) throw new CoreError('CANCELLED','Suite interrupted.');
    s.sessions++;
    checkpoint();
  };
  try {
    verifiedOverlay(transaction.files, ports.staticAgent,s.agent,s.effectiveScope,s.userFiles);
    for (const row of s.rows) {
      if (row.status==='skipped'||row.status==='completed'&&intact(transaction, row)) continue;
      control.check();
      if (signal.aborted || remaining()<=0) {stop(timer.aborted?'TIME_LIMIT':'CANCELLED',!timer.aborted);break;}
      const item=ports.assets.frozenCase(project,row,s.suite);
      if (row.status==='pending' && !row.reason && row.minimumSessions>available(s,s.rows.flatMap(r=>r.children??[]))) {stop('SESSION_LIMIT');break;}
      progress?.('case '+row.caseId+' '+row.repetition+'/'+row.repetitions);
      row.status='running';
      delete row.reason;
      checkpoint();
      try {
        await execute(transaction, s,row,item,{...ports,reserveSession,checkCancellation:control.check},signal,checkpoint);
        row.status='completed';
      } catch (error) {
        if (!(error instanceof CoreError)) throw error;
        control.check();
        const retry=error.code==='EVALUATION_TIMEOUT' && !signal.aborted && remaining()>=1000 &&
          s.sessions<s.maxSessions && (row.caseType==='skill_trigger'||row.children?.some(child=>!child.closed));
        const interrupted=cancellation.aborted||error.code==='AWAITING_REVIEW'||retry;
        row.reason=cancellation.aborted?control.reason():error.code;
        row.status=interrupted?'pending':error.code==='CASE_STALE'?'skipped':'failed';
        if (retry || error.code==='AWAITING_REVIEW') {stop(error.code,true);break;}
        if (signal.aborted || error.code==='CHANGE_CONFLICT' || error.code==='SESSION_LIMIT') throw error;
      }
      checkpoint();
    }
    if (s.status==='running') {
      const incomplete=s.rows.find(row=>row.status!=='completed');
      if (incomplete) stop(incomplete.reason??'TRIAL_FAILED');
      else s.status='completed';
    }
  } catch (error) {
    stop(timer.aborted?'TIME_LIMIT':cancellation.aborted?'CANCELLED':error instanceof CoreError?error.code:'SUITE_FAILED',cancellation.aborted&&!timer.aborted);
    if (!(error instanceof CoreError)) throw error;
  } finally {
    if (cancellation.aborted && control.reason()!=='CANCELLED' && !timer.aborted) {
      stop(control.reason(),control.reason()!=='STOPPED');
    }
    control.close();
    beat.close();
    try {
      if (s.changeId || s.models.length===2) s.summary=summarizeSuite(requireEvaluator(ports.evaluator),s);
      if (s.status==='stopped') for (const row of s.rows) for (const child of row.children??[]) child.closed=true;
      s.usage=suiteUsage(s);
      checkpoint();
    } finally {work.close();}
  }
  return s;
}

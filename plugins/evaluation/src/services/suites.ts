import type {EvaluationFiles} from '../storage.js';
import {reviewUsage,sumUsage} from './trial-usage.js';
import type {EvaluationStorage} from '../storage.js';
import {evaluationBudget,requireBudget,trialCost} from '../session-budget.js';
import {reviewer} from './model-settings.js';
import {settings} from '@wombat/runtime';
import { allocate, available, digest, heartbeat, requestControl, settle, watchCancellation } from '@wombat/runtime';
import {
  CoreError, type Command, type EvaluationCase, type EvaluationTrial, type SkillEvaluation,
  type SuiteResult, type SuiteRow,
} from '@wombat/protocol/contracts';
import {
  outsideProject, type StaticWorkspaceAgent, validateCriterion,
} from '@wombat/workspace';
import { blindOutcome, taskScore, summarizePairs } from '../summary.js';
import { randomUUID } from 'node:crypto';

import { baselineKey, type EvaluationPorts } from './task-plan.js';
import { artifactsIntact } from './task-files.js';
import { compare,comparableProfiles } from './judgement.js';
import { evaluateSkill, skillStats } from './skill.js';
import { evaluationAction } from './task-run.js';
import { fingerprints, verifiedOverlay, overlay } from './overlay.js';
import { openSuite, saveSuite } from './suite-record.js';
import { readEvaluation } from './records.js';
import { skillRecord } from './case-source.js';

type SuitePorts=EvaluationPorts & {
  openSkill:import('../ports/skill-executor.js').SkillExecutor;
  staticAgent:StaticWorkspaceAgent;
  skill(agent:SuiteResult['agent']):boolean;
};
type Request=Exclude<Extract<Command,{action:`suite_${string}`}>,{action:"suite_create"}>;
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
function binding(io:EvaluationFiles, s:SuiteResult,target:string,ports:Pick<EvaluationPorts,'candidate'|'assets'>) {
  const candidate=s.changeId && s.revision?ports.candidate(s.changeId,s.revision):ports.assets.baselineSnapshot(s.project,target);
  if (candidate.project!==s.project || candidate.target.replaceAll('\\','/')!==target) throw invalid('Candidate scope mismatch.');
  return {candidate,hash:digest(JSON.stringify([target,candidate.baseline,candidate.activationVersion,s.revision]))};
}
function plan(transaction: EvaluationStorage, r:Extract<Request,{action:'suite_plan'}>,project:string,ports:SuitePorts) {
  const {agent,mode,model,changeId,revision}=r;
  const models=mode==='model_upgrade'?[r.baselineModel??'',r.candidateModel??'']:[model??''];
  if (r.reviewerModel!==undefined && (!r.reviewerModel.trim()||/[\x00-\x1f\x7f]/.test(r.reviewerModel))) throw invalid('Choose a fixed reviewer model.');
  if (models.some(m=>!m.trim()) || models[0]===models[1] || !!changeId!==!!revision ||
      (mode==='model_upgrade' && changeId) || (mode==='harness_pruning' && !changeId)) throw invalid('Choose matching suite models and revisions.');
  const candidate=changeId && revision?ports.candidate(changeId,revision):undefined;
  if (candidate?.project && candidate.project!==project) throw invalid('Select a change in this project.');
  const selected=r.target??candidate?.target.replaceAll('\\','/');
  if (r.suiteId && (r.caseIds || r.tags)) throw invalid('Select a saved Suite or a Case filter.');
  const definition=r.suiteId?ports.assets.readSuiteDefinition(project,r.suiteId):undefined;
  const caseIds=definition?.caseIds??r.caseIds;
  const items=ports.assets.caseSnapshot(project).filter(item=>item.status==='active' && (!caseIds || caseIds.includes(item.caseId)) &&
    (!selected || item.target==='*' || item.target===selected) && r.tags?.every(tag=>item.tags.includes(tag))!==false);
  if (!items.length || (caseIds && items.length!==caseIds.length)) throw new CoreError('NO_MATCHING_CASES','Select active Cases for the target.',{missing:caseIds?.filter(id=>!items.some(i=>i.caseId===id)),target:r.target});
  if (caseIds) items.sort((a,b)=>caseIds.indexOf(a.caseId)-caseIds.indexOf(b.caseId));
  const overrides=new Map(r.caseSettings?.map(option=>[option.caseId,option]));
  if (overrides.size!==(r.caseSettings?.length??0) || [...overrides.keys()].some(id=>!items.some(item=>item.caseId===id)))
    throw invalid('Each Case override must refer to one distinct selected Case.');
  const effectiveScope=r.effectiveScope??'workspace';
  const supported=!r.userFiles?.length || ports.staticAgent.supportsOverlay(agent);
  const userFiles=supported?fingerprints(overlay(transaction.files, ports.staticAgent,agent,effectiveScope,r.userFiles)):[];
  const review=reviewer({...r,model:models[0]});
  const s:SuiteResult={kind:'suite',...settings(r),reviewerAgent:review.agent,reviewerEffort:review.effort,reviewerSpeed:review.speed,reviewerModel:review.model,assemblySha256:ports.assemblySha256,project,suiteRunId:randomUUID(),agent,mode,models,changeId,revision,effectiveScope,userFiles,
    suite:definition?{id:definition.id,revision:definition.revision}:undefined,
    status:'planned',rows:[],estimatedSessions:0,maxSessions:r.maxSessions??100,sessions:0,timeoutMs:r.timeoutMs??300000,elapsedMs:0};
  for (const item of items) {
    const target=item.target==='*'?selected??(ports.staticAgent.instructionTarget(agent)):item.target;
    const {caseId,title,caseType}=item;
    const {stalePaths}=ports.assets.caseHealth(item);
    const skill=caseType==='skill_trigger';
    let reason:string|undefined;
    if (stalePaths.length) reason='CASE_STALE';
    else if (!supported || userFiles.length && skill) reason='OVERLAY_UNAVAILABLE';
    else if (!ports.staticAgent.matchesLayout(agent,target)) reason='AGENT_LAYOUT_MISMATCH';
    else if (skill && !ports.skill(agent) || !skill && !ports.agent(agent)) reason='ISOLATED_EXECUTION_UNAVAILABLE';
    for (const rule of item.criteria??[]) validateCriterion(rule,target);
    const bound=reason?undefined:binding(transaction.files, s,target,ports);
    const scopeSha256=bound?.hash??digest(target);
    const sides=changeId?2:models.length;
    const plannedChecks=skill?item.probes?.length??0:item.criteria?.filter(rule=>rule.mandatory!==false).length??0;
    const {minimum:minimumSessions,estimated:sessions}=skill?trialCost(sides*plannedChecks,false,false):
      trialCost(sides,!!item.criteria?.some(c=>c.kind==='content'),!!(item.blind&&changeId));
    const setting=overrides.get(caseId);
    const repetitions=setting?.repetitions??r.repetitions??1;
    const purpose=setting?.purpose??(mode==='harness_pruning'?'preserve':'improve');
    const threshold=setting?.threshold??0;
    for (let repetition=1;repetition<=repetitions;repetition++)
      s.rows.push({caseId,title,target,revision:item.revision,caseType,scopeSha256,sessions,minimumSessions,plannedChecks,status:reason?'skipped':'pending',
        purpose,repetition,repetitions,threshold,reason,stalePaths:stalePaths.length?stalePaths:undefined});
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
  if (s.needs.content||s.needs.blind) {
    if (!ports.role(r.reviewerAgent??agent)) throw invalid('Unavailable review agent.');
  }
  s.assemblySha256=ports.plannedAssembly?.(s.needs)??ports.assemblySha256;
  ports.assets.freezeCases(project,s.rows,s.suite);
  return saveSuite(transaction, s);
}

// Recheck the original trigger record, Case revision and target before offering
// an apply request. Trigger probes never substitute for a task trial reference.
export function currentSkillComparison(transaction: EvaluationStorage, s:SuiteResult,row:SuiteRow,ports:Pick<EvaluationPorts,'candidate'|'assets'>) {
  if (!s.changeId || !s.revision || row.skillEvaluationIds?.length!==1) return false;
  try {
    const evidence=skillRecord(transaction, row.skillEvaluationIds[0]);
    const item=ports.assets.caseSnapshot(s.project).find(c=>c.caseId===row.caseId);
    return !!item && item.status==='active' && item.revision===row.revision && ports.assets.caseHealth(item).health==='ready' &&
      evidence.completed && !evidence.staticOnly && evidence.project===s.project && evidence.agent===s.agent &&
      evidence.model===s.models[0] && evidence.effort===s.effort && evidence.speed===s.speed && evidence.changeId===s.changeId && evidence.revision===s.revision &&
      evidence.target===row.target && binding(transaction.files, s,row.target,ports).hash===row.scopeSha256 &&
      evidence.cases.length===item.probes?.length && evidence.cases.every((c,i)=>{
        const probe=item.probes![i];
        return c.id===probe.id && c.promptSha256===digest(probe.prompt) && c.kind===probe.kind && c.split===probe.split;
      }) && JSON.stringify(skillStats(evidence.cases))===JSON.stringify(row.stats);
  } catch (error) {
    if (error instanceof CoreError) return false;
    throw error;
  }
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
  const {candidate,hash}=binding(transaction.files, s,row.target,ports);
  if (hash!==row.scopeSha256) throw new CoreError('CHANGE_CONFLICT','Frozen target changed.');
  const files=item.inputs.map(i=>i.path);
  if (item.caseType==='skill_trigger') {
    const native=ports.skill(agent);
    if (!native) throw new CoreError('ISOLATED_EXECUTION_UNAVAILABLE','No isolated Skill agent.');
    const results:SkillEvaluation[]=[];
    for (const [index,model] of s.models.entries()) {
      const operationId=digest(JSON.stringify([s.suiteRunId,row.caseId,row.repetition,index]));
      const request={action:'skill_evaluate' as const,changeId:changeId??item.caseId,revision:revision??item.revision,agent,model,...settings(s),files,cases:item.probes};
      const result=await evaluateSkill(transaction, request,changeId?candidate:{...candidate,candidate:candidate.baseline??''},
        ports.staticAgent,ports.openSkill,native,signal,!changeId,item,undefined,operationId,ports.reserveSession);
      results.push(result);
      row.skillEvaluationIds=results.map(r=>r.evaluationId);
      checkpoint();
    }
    const cases=results[0].cases.map((c,i)=>({...c,candidate:results[1]?.cases[i].baseline??c.candidate}));
    row.stats=skillStats(cases);
    if (changeId || s.models.length===2) {
      const pass=(value:string)=>['correct_trigger','correct_non_trigger','explicit_load'].includes(value);
      const complete=results.every(r=>r.completed&&!r.staticOnly&&r.cases.length===item.probes?.length);
      const changed=results.some(r=>r.agentVersion!==results[0].agentVersion);
      const gap=!complete||cases.some(c=>[c.baseline.outcome,c.candidate.outcome].includes('unconfirmed'));
      const score=(side:'baseline'|'candidate')=>cases.filter(c=>pass(c[side].outcome)).length/cases.length;
      row.pair={before:gap?undefined:score('baseline'),after:gap?undefined:score('candidate'),
        failure:cases.some(c=>!pass(c.candidate.outcome)&&c.candidate.outcome!=='unconfirmed'),
        regression:cases.some(c=>pass(c.baseline.outcome)&&!pass(c.candidate.outcome)&&c.candidate.outcome!=='unconfirmed'),
        incomparable:changed,gap:changed?'AGENT_DRIFT':gap?'PROBE_UNCONFIRMED':undefined};
    }
    const left=cases.map(c=>c.baseline.usage),right=s.models.length===2||changeId?cases.map(c=>c.candidate.usage):[];
    row.usage={execution:sumUsage([...left,...right]),baseline:sumUsage(left),candidate:sumUsage(right),overhead:reviewUsage([])};
    return;
  }
  const scoped={...ports,reserveSession:undefined,parentRun:{kind:'suite' as const,id:s.suiteRunId},reviewerModel:s.reviewerModel??s.models[0],fixture:item};
  const trials:EvaluationTrial[]=[];
  let preference:ReturnType<typeof blindOutcome>|undefined;
  const conditions:string[]=[];
  const overhead=[];
  row.trials=[];
  const children=row.children??=[];
  for (const [index,model] of s.models.entries()) {
    if (signal.aborted) throw new CoreError('CANCELLED','Suite interrupted.');
    let child=children[index];
    const {plan,run:existing}=child
      ?await evaluationAction(transaction, {action:'evaluation_status',evaluationId:child.evaluationId},scoped,signal)
      :await evaluationAction(transaction, {action:'evaluation_plan',operationId:digest(JSON.stringify([s.suiteRunId,row.caseId,row.repetition,index])),agent,model,...settings(s),reviewerAgent:s.reviewerAgent,reviewerEffort:s.reviewerEffort,reviewerSpeed:s.reviewerSpeed,files,requires:item.requires,prompt:item.prompt!,criteria:item.criteria!,
      blind:item.blind,effectiveScope:s.effectiveScope,userFiles:s.userFiles.map(f=>f.path),
      ...changeId&&revision?{changeId,revision}:{mode:'baseline' as const,project,target:row.target}},scoped,signal);
    if (plan.status!=='ready') throw new CoreError(plan.capabilityGap??'EVALUATION_UNAVAILABLE',plan.environmentError??'Blocked trial.');
    if (JSON.stringify(plan.inputs)!==JSON.stringify(item.inputs.map(({fixtureKey,...input})=>input)) ||
      JSON.stringify(plan.userFiles)!==JSON.stringify(s.userFiles) || binding(transaction.files, s,row.target,ports).hash!==hash) {
      throw new CoreError('CASE_STALE','The frozen material changed.');
    }
    if (plan.parentRun?.kind!=='suite'||plan.parentRun.id!==s.suiteRunId||plan.model!==model||plan.effort!==s.effort||plan.speed!==s.speed||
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
    const completed=plan.specs.map(spec=>run.trials.filter(t=>t.specId===spec.specId).at(-1));
    for (const trial of completed) {
      if (!trial || trial.status!=='completed' || !artifactsIntact(transaction.files, trial))
        throw new CoreError('INVALID_RECORD','A child result is incomplete.');
      trials.push(trial);
      const ref=trial.specId==='baseline'?run.baseline:run.candidate;
      if (!ref||ref.trialId!==trial.trialId) throw new CoreError('INVALID_RECORD','Missing child assessment.');
      row.trials.push(ref);
    }
    overhead.push(...run.trials.flatMap(t=>t.attempts??[]),...run.attempts??[]);
    checkpoint();
  }
  if (trials.length===2) {
    const incomparable=new Set(conditions).size!==1 || !comparableProfiles(trials[0].actual,trials[1].actual,s.models.length===2);
    row.pair={preference,before:taskScore(trials[0]),after:taskScore(trials[1]),incomparable,
      failure:trials[1].criteria.some(c=>c.mandatory!==false && c.status==='fail'),regression:false};
    if (incomparable) row.pair.gap='CONDITIONS_CHANGED';
    else {
      row.comparisons=compare(item.criteria!,{ref:row.trials[0],trial:trials[0]},{ref:row.trials[1],trial:trials[1]},s.models.length===2);
      row.pair.regression=row.comparisons.some(c=>c.mandatory!==false && c.outcome==='regressed');
      if (row.comparisons.some(c=>c.mandatory!==false && c.outcome==='unconfirmed')) row.pair.gap='UNCONFIRMED_CRITERION';
    }
  }
  row.criteria=trials.at(-1)!.criteria.map(({criterionId,status,mandatory})=>({criterionId,status,...(mandatory===false?{mandatory}:{} )}));
  row.usage={execution:sumUsage(trials.map(t=>t.usage)),baseline:trials[0].usage,candidate:trials[1]?.usage,
    overhead:reviewUsage(overhead.map(a=>a.usage))};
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
    if (plan.assemblySha256!==ports.assemblySha256) throw new CoreError('CHANGE_CONFLICT','The suite bindings changed. Create a new plan.');
    const prior=requests?.find(row=>row.id===r.requestId);
    if (!prior && plan.status===(r.action==='suite_run'?'planned':'interrupted')) {
      const {suiteRunId,suite,mode,agent,models,effectiveScope,userFiles,changeId,revision,maxSessions,timeoutMs}=plan;
      const cases=plan.rows.map(({caseId,title,revision,target,scopeSha256,caseType,sessions,minimumSessions,plannedChecks,repetition,repetitions,purpose,threshold})=>
        ({caseId,title,revision,target,scopeSha256,caseType,sessions,minimumSessions,plannedChecks,repetition,repetitions,purpose,threshold}));
      if (r.action==='suite_resume' && !plan.executionScopeSha256) throw invalid('Missing original suite scope.');
      executionScopeSha256=ports.authorize({effects:['model','execute'],project,operation:'suite.run',
    bindings:{models:[...models,plan.reviewerModel],sessions:maxSessions},details:{
        suiteRunId,suite,mode,agent,models,...settings(plan),reviewerAgent:plan.reviewerAgent,reviewerModel:plan.reviewerModel??models[0],reviewerEffort:plan.reviewerEffort,reviewerSpeed:plan.reviewerSpeed,effectiveScope,userFiles,changeId,revision,maxSessions,timeoutMs,cases,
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
    control.admit(30000);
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
        const interrupted=cancellation.aborted||error.code==='AWAITING_REVIEW';
        row.reason=cancellation.aborted?control.reason():error.code;
        row.status=interrupted?'pending':error.code==='CASE_STALE'?'skipped':'failed';
        if (error.code==='AWAITING_REVIEW') {stop(error.code,true);break;}
        if (signal.aborted || error.code==='CHANGE_CONFLICT' || error.code==='SESSION_LIMIT') throw error;
      }
      checkpoint();
    }
    if (s.status==='running') s.status='completed';
  } catch (error) {
    stop(timer.aborted?'TIME_LIMIT':cancellation.aborted?'CANCELLED':error instanceof CoreError?error.code:'SUITE_FAILED',cancellation.aborted&&!timer.aborted);
    if (!(error instanceof CoreError)) throw error;
  } finally {
    if (cancellation.aborted && control.reason()!=='CANCELLED' && !timer.aborted) {
      stop(control.reason(),control.reason()!=='STOPPED');
      if (s.status==='stopped') for (const row of s.rows) for (const child of row.children??[]) child.closed=true;
    }
    control.close();
    beat.close();
    try {
      if (s.changeId || s.models.length===2) s.summary=summarizePairs(s.rows.map(row=>({
        caseId:row.caseId,revision:row.revision,purpose:row.purpose,repetition:row.repetition,
        repetitions:row.repetitions,threshold:row.threshold,metric:row.caseType==='task'?'task_pass':'activation',
        ...(row.status==='completed'?row.pair:{gap:row.reason??row.status}),
      })));
      const rows=s.rows.filter(row=>row.status!=='skipped');
      const sum=(key:keyof NonNullable<SuiteRow['usage']>)=>sumUsage(rows.map(row=>row.usage?.[key]));
      s.usage={execution:sum('execution'),overhead:sum('overhead'),baseline:sum('baseline'),candidate:sum('candidate')};
      checkpoint();
    } finally {work.close();}
  }
  return s;
}

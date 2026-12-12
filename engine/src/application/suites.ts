import { randomUUID } from 'node:crypto';
import { CoreError, type AgentRequest, type EvaluationCase, type SkillEvaluation, type SuiteRow, type SuiteResult, type EvaluationTrial } from '@wombat/protocol';
import { digest,projectRoot } from '../infra/workspace-files.js';
import { matchesLayout } from '../infra/workspace-target.js';
import { sumUsage,reviewUsage } from '../infra/trial-usage.js';
import { skillEvaluationHosts,staticWorkspaceHost } from '../hosts/index.js';
import { artifactsIntact, collectInputs, baselineSnapshot, caseHealth, caseSnapshot, compare, evaluateSkill, evaluationAction,
  fingerprints, verifiedOverlay,openSuite, outsideProject, overlay, readEvaluation, saveSuite, skillRecord, skillStats, validateCriterion,
  type EvaluationPorts } from '../domains/evaluation/index.js';

type Request=Extract<AgentRequest['params'],{action:`suite_${string}`}>;
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
function binding(s:SuiteResult,target:string,ports:Pick<EvaluationPorts,'candidate'>) {
  const candidate=s.changeId && s.revision?ports.candidate(s.changeId,s.revision):baselineSnapshot(s.project,target);
  if (candidate.project!==s.project || candidate.target.replaceAll('\\','/')!==target) throw invalid('Candidate scope mismatch.');
  return {candidate,hash:digest(JSON.stringify([target,candidate.baseline,candidate.activationVersion,s.revision]))};
}
function plan(r:Extract<Request,{action:'suite_plan'}>,project:string,ports:EvaluationPorts) {
  const {host,mode,model,changeId,revision}=r;
  const models=mode==='model_upgrade'?[r.baselineModel??'',r.candidateModel??'']:[model??''];
  if (models.some(m=>!m.trim()) || models[0]===models[1] || !!changeId!==!!revision ||
      (mode==='model_upgrade' && changeId) || (mode==='harness_pruning' && !changeId)) throw invalid('Choose matching suite models and revisions.');
  const candidate=changeId && revision?ports.candidate(changeId,revision):undefined;
  if (candidate?.project && candidate.project!==project) throw invalid('Select a change in this project.');
  const selected=r.target??candidate?.target.replaceAll('\\','/');
  const items=caseSnapshot(project).filter(item=>item.status==='active' && (!r.caseIds || r.caseIds.includes(item.caseId)) &&
    (!selected || item.target==='*' || item.target===selected) && r.tags?.every(tag=>item.tags.includes(tag))!==false);
  if (!items.length || (r.caseIds && items.length!==r.caseIds.length)) throw invalid('Select active Cases for the target.');
  const effectiveScope=r.effectiveScope??'workspace';
  const userFiles=fingerprints(overlay(effectiveScope,r.userFiles));
  const s:SuiteResult={kind:'suite',project,suiteRunId:randomUUID(),host,mode,models,changeId,revision,effectiveScope,userFiles,
    status:'planned',rows:[],estimatedSessions:0,maxSessions:r.maxSessions??100,sessions:0,timeoutMs:r.timeoutMs??300000,elapsedMs:0};
  for (const item of items) {
    const target=item.target==='*'?selected??(host==='claude-code'?'CLAUDE.md':'AGENTS.md'):item.target;
    const {caseId,title,caseType}=item;
    const {stalePaths}=caseHealth(item);
    const skill=caseType==='skill_trigger';
    let reason:string|undefined;
    if (stalePaths.length) reason='CASE_STALE';
    else if (userFiles.length && (host!=='codex'||skill)) reason='OVERLAY_UNAVAILABLE';
    else if (!matchesLayout(host,target)) reason='HOST_LAYOUT_MISMATCH';
    else if (skill && !skillEvaluationHosts[host] || !skill && !ports.host(host)) reason='ISOLATED_EXECUTION_UNAVAILABLE';
    else if (host==='claude-code' && (item.criteria?.some(c=>c.kind==='command'||c.path!=='answer.txt') ||
      item.inputs.some(i=>i.path.toLowerCase()==='answer.txt'))) reason='TEXT_DELIVERY_ONLY';
    for (const rule of item.criteria??[]) validateCriterion(rule,target);
    const bound=reason?undefined:binding(s,target,ports);
    const accepts=ports.host(host)?.acceptsInput;
    if (bound && accepts && !skill) {
      const files=collectInputs(bound.candidate,item.inputs.map(i=>i.path),item.inputMode==='frozen_fixture'?item:undefined);
      const sides=[bound.candidate.baseline,...changeId?[bound.candidate.candidate]:[]];
      if(sides.some(text=>!accepts(item.prompt!,text===null?files:[...files,{path:target,bytes:Buffer.from(text)}]))) reason='TEXT_INPUT_UNSUPPORTED';
    }
    const scopeSha256=bound?.hash??digest(target);
    const sides=changeId?2:models.length;
    const sessions=skill?sides*(item.probes?.length??0):sides*(item.criteria?.some(c=>c.kind==='content')?3:1)+(item.blind&&changeId?2:0);
    s.rows.push({caseId,title,target,revision:item.revision,caseType,scopeSha256,sessions,status:reason?'skipped':'pending',
      reason,stalePaths:stalePaths.length?stalePaths:undefined});
    if (!reason) s.estimatedSessions+=sessions;
  }
  return saveSuite(s);
}

// Recheck the original trigger record, Case revision and target before offering
// an apply request. Trigger probes never substitute for a task trial reference.
export function currentSkillComparison(s:SuiteResult,row:SuiteRow,ports:Pick<EvaluationPorts,'candidate'>) {
  if (!s.changeId || !s.revision || row.skillEvaluationIds?.length!==1) return false;
  try {
    const evidence=skillRecord(row.skillEvaluationIds[0]);
    const item=caseSnapshot(s.project).find(c=>c.caseId===row.caseId);
    return !!item && item.status==='active' && item.revision===row.revision && caseHealth(item).health==='ready' &&
      evidence.completed && !evidence.staticOnly && evidence.project===s.project && evidence.host===s.host &&
      evidence.model===s.models[0] && evidence.changeId===s.changeId && evidence.revision===s.revision &&
      evidence.target===row.target && binding(s,row.target,ports).hash===row.scopeSha256 &&
      evidence.cases.length===item.probes?.length && evidence.cases.every((c,i)=>{
        const probe=item.probes![i];
        return c.id===probe.id && c.promptSha256===digest(probe.prompt) && c.kind===probe.kind && c.split===probe.split;
      }) && JSON.stringify(skillStats(evidence.cases))===JSON.stringify(row.stats);
  } catch (error) {
    if (error instanceof CoreError) return false;
    throw error;
  }
}

function intact(row:SuiteRow) {
  try {
    if (row.caseType==='skill_trigger') return !!row.skillEvaluationIds?.every(id=>skillRecord(id).completed);
    return !!row.trials?.every(ref=>{
      const run=readEvaluation(ref.evaluationId).runs.find(r=>r.runId===ref.runId);
      return run?.status==='completed' && run.trials.some(t=>t.trialId===ref.trialId) &&
        run.trials.every(t=>artifactsIntact(t.trialId,t.artifacts));
    });
  } catch {return false;}
}
async function execute(s:SuiteResult,row:SuiteRow,item:EvaluationCase,ports:EvaluationPorts,signal:AbortSignal,checkpoint:()=>void) {
  const {project,host,changeId,revision}=s;
  const {candidate,hash}=binding(s,row.target,ports);
  if (hash!==row.scopeSha256) throw new CoreError('CHANGE_CONFLICT','Frozen target changed.');
  const files=item.inputs.map(i=>i.path);
  if (item.caseType==='skill_trigger') {
    const native=skillEvaluationHosts[host]!;
    const results:SkillEvaluation[]=[];
    for (const model of s.models) {
      const request={action:'skill_evaluate' as const,changeId:changeId??item.caseId,revision:revision??item.revision,host,model,files,cases:item.probes};
      const result=await evaluateSkill(request,changeId?candidate:{...candidate,candidate:candidate.baseline??''},
        staticWorkspaceHost,{...native,observe:async(...args)=>{ports.reserveSession?.();return native.observe(...args);}},signal,!changeId);
      results.push(result);
      row.skillEvaluationIds=results.map(r=>r.evaluationId);
      checkpoint();
    }
    const cases=results[0].cases.map((c,i)=>({...c,candidate:results[1]?.cases[i].baseline??c.candidate}));
    row.stats=skillStats(cases);
    const left=cases.map(c=>c.baseline.usage),right=s.models.length===2||changeId?cases.map(c=>c.candidate.usage):[];
    row.usage={execution:sumUsage([...left,...right]),baseline:sumUsage(left),candidate:sumUsage(right),overhead:reviewUsage([])};
    return;
  }
  const scoped={...ports,reviewerModel:s.models[0],fixture:item.inputMode==='frozen_fixture'?item:undefined};
  const trials:EvaluationTrial[]=[];
  const overhead=[];
  row.trials=[];
  for (const model of s.models) {
    if (signal.aborted) throw new CoreError('CANCELLED','Suite interrupted.');
    const {plan}=await evaluationAction({action:'evaluation_plan',host,model,files,prompt:item.prompt!,criteria:item.criteria!,
      blind:item.blind,effectiveScope:s.effectiveScope,userFiles:s.userFiles.map(f=>f.path),
      ...changeId&&revision?{changeId,revision}:{mode:'baseline' as const,project,target:row.target}},scoped,signal);
    if (plan.status!=='ready') throw new CoreError(plan.capabilityGap??'EVALUATION_UNAVAILABLE','Blocked trial.');
    if (JSON.stringify(plan.inputs)!==JSON.stringify(item.inputs.map(({fixtureKey,...input})=>input)) ||
      JSON.stringify(plan.userFiles)!==JSON.stringify(s.userFiles) || binding(s,row.target,ports).hash!==hash) {
      throw new CoreError('CASE_STALE','The frozen material changed.');
    }
    const {run}=await evaluationAction({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:s.suiteRunId},scoped,signal);
    if (!run || run.status!=='completed') throw new CoreError(run?.reason??'TRIAL_FAILED','Incomplete trial.');
    trials.push(...run.trials);
    for (const trial of run.trials) row.trials.push({evaluationId:plan.evaluationId,runId:run.runId,trialId:trial.trialId});
    overhead.push(...run.trials.flatMap(t=>t.attempts??[]),...run.attempts??[]);
    checkpoint();
  }
  if (trials.length===2) row.comparisons=compare(item.criteria!,{ref:row.trials[0],trial:trials[0]},{ref:row.trials[1],trial:trials[1]});
  row.criteria=trials.at(-1)!.criteria.map(({criterionId,status})=>({criterionId,status}));
  row.usage={execution:sumUsage(trials.map(t=>t.usage)),baseline:trials[0].usage,candidate:trials[1]?.usage,
    overhead:reviewUsage(overhead.map(a=>a.usage))};
}

export async function suiteAction(r:Request,ports:EvaluationPorts,outer?:AbortSignal,stepDeadline=Infinity,progress?:(message:string)=>void) {
  const project=projectRoot(r.project);
  outsideProject(project);
  if (r.action==='suite_plan') return plan(r,project,ports);
  const {result:s,work}=openSuite(project,r.suiteRunId,r.action==='suite_status'?undefined:r);
  if (!work) return s;
  const {checkpoint,expires}=work;
  const timer=AbortSignal.timeout(Math.max(1,expires-Date.now()));
  const signal=outer?AbortSignal.any([outer,timer]):timer;
  const stop=(reason:string,canResume=false)=>{s.reason=reason;s.status=canResume?'interrupted':'stopped';};
  const reserveSession=()=>{
    if (s.sessions>=s.maxSessions) throw new CoreError('SESSION_LIMIT','No sessions left.');
    if (signal.aborted) throw new CoreError('CANCELLED','Suite interrupted.');
    s.sessions++;
    checkpoint();
  };
  let progressed=false;
  try {
    verifiedOverlay(s.effectiveScope,s.userFiles);
    for (const row of s.rows) {
      if (row.status==='skipped'||row.status==='completed'&&intact(row)) continue;
      if (signal.aborted || Date.now()>=expires) {stop(timer.aborted?'TIME_LIMIT':'CANCELLED',!timer.aborted);break;}
      if (progressed && Date.now()>=stepDeadline) {stop('STEP_BUDGET',true);break;}
      const item=caseSnapshot(project).find(c=>c.caseId===row.caseId);
      if (!item || item.revision!==row.revision) throw new CoreError('CHANGE_CONFLICT','Case revision changed.');
      const health=caseHealth(item);
      if (health.health==='stale') {Object.assign(row,{status:'skipped',reason:'CASE_STALE',stalePaths:health.stalePaths});checkpoint();continue;}
      if (s.sessions+row.sessions>s.maxSessions) {stop('SESSION_LIMIT');break;}
      progress?.('case '+row.caseId);
      row.status='running';
      delete row.reason;
      checkpoint();
      try {
        await execute(s,row,item,{...ports,reserveSession},signal,checkpoint);
        row.status='completed';
      } catch (error) {
        if (!(error instanceof CoreError)) throw error;
        row.reason=error.code;
        row.status=error.code==='CASE_STALE'?'skipped':'failed';
        if (signal.aborted || error.code==='CHANGE_CONFLICT' || error.code==='SESSION_LIMIT') throw error;
      }
      progressed=true;
      checkpoint();
    }
    if (s.status==='running') s.status='completed';
  } catch (error) {
    stop(timer.aborted?'TIME_LIMIT':error instanceof CoreError?error.code:'SUITE_FAILED',!!outer?.aborted&&!timer.aborted);
    if (!(error instanceof CoreError)) throw error;
  } finally {
    const rows=s.rows.filter(row=>row.status!=='skipped');
    const sum=(key:keyof NonNullable<SuiteRow['usage']>)=>sumUsage(rows.map(row=>row.usage?.[key]));
    s.usage={execution:sum('execution'),overhead:sum('overhead'),baseline:sum('baseline'),candidate:sum('candidate')};
    checkpoint();
  }
  return s;
}

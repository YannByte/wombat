import {CoreError,type Command,type ExplorationBatch} from '@wombat/protocol/contracts';
import {fingerprint,note} from '@wombat/runtime';
import type {WorkspaceService} from '@wombat/workspace';
import type {ImprovementStorage} from '../storage.js';
import type {ImprovementPlan} from './improvement-plan.js';
import {runImprover} from '../engine.js';
import type {ImprovementContext} from '../improver.js';
import type {AttemptBatch} from '../attempt.js';
import {originals,revisions,assessed,type ExecutionContext} from './batch-context.js';
import {sameTrial,trialRef} from './selection.js';
import {controlTrial} from './control-trial.js';
import {resolveScope} from './edit-scope.js';
import {trialRequest,improverProfile,bindImprover,type proposalFindings} from './plan-exploration.js';
import {prepareDispatch} from './dispatch.js';
import {probe} from './probe.js';
import {probeResults} from './probe-results.js';
import {sessionSource,methodAdvice} from './advice.js';
import {readProposal} from './proposal.js';
import {explorationById} from './lifecycle.js';
import {attemptsOf,type RevisionIntent,type AdviceJournal} from './exploration-record.js';

type MethodRun={
  policy:ImprovementPlan;
  registration:{pending?:RevisionIntent;advice:AdviceJournal};
  registerRevision:WorkspaceService['proposeExploration'];
  findings:ReturnType<typeof proposalFindings>;
  submission?:Extract<Command,{action:'exploration_submit'}>;
  protect(sessions:number):void;
};

// Minimum reservation for one new revision under the frozen evaluation plan.
export function trialSessions(plan:ExecutionContext['plan']) {
  return plan.probeOnly?1:1+Number(plan.criteria.some(rule=>rule.kind==='content'))+Number(!!plan.blind);
}

// This is the authority boundary. Only the capability view and detached
// observations cross into the method. The journal and session stay here.
export async function runTrials(transaction:ImprovementStorage,execution:ExecutionContext,
    round:ExplorationBatch,input:MethodRun) {
  const {policy,registration,registerRevision,findings,submission,protect}=input;
  const {plan,report,ports,evaluation,signal,remaining,checkpoint,reserveSession}=execution;
  const {baseline,budget:{maxSessions}}=report;
  const {trial:scoped,readAgent}=ports;
  const {requestId}=round;
  const advise=methodAdvice(ports.advice,ports.method.instructions)(plan.project,
    {baseline:structuredClone(baseline),planId:report.planId,budget:{improverSource:report.budget.improverSource,currentRoles:report.budget.currentRoles}},submission);
  let reservedCalls=0;
  const branchCost=trialSessions(plan);
  const profile={...plan,exploration:policy.budget};
  await evaluation.verifyAgent(plan,scoped,signal);
  function sessionCost(name:string) {
    if (!policy.sessions.includes(name))
      throw new CoreError('CAPABILITY_UNAVAILABLE','This session was not included in the frozen method.');
    return Number(sessionSource(policy.budget,name)==='isolated');
  }
  const role=policy.sessions.some(sessionCost)?
    await bindImprover(transaction,readAgent,profile,signal):undefined;
  if (role?.fingerprint!==policy.sessionBinding) throw new CoreError('CHANGE_CONFLICT','Improver session binding changed.');
  // Advice may inspect several trials. Its own deadline is bounded by the
  // exploration, whose cancellation signal also covers time already spent.
  const timeoutMs=Math.min(300_000,report.budget.timeoutMs);
  const context=role && {...role,...improverProfile(profile),timeoutMs,signal,
    reserveSession:()=>reserveSession(timeoutMs)};
  const prior=report.budget.reuse?explorationById(transaction,plan.project,report.budget.reuse):undefined;
  if (report.budget.reuse && (!prior||prior.status!=='stopped')) throw new CoreError('CHANGE_CONFLICT','The prior exploration is unavailable.');
  const reusable=prior?.kind==='exploration' && prior.methodRevision===policy.methodRevision && prior.method===policy.method &&
    prior.baseline.assessmentId===baseline.assessmentId && prior.batches[0]?.completed?revisions(prior.batches[0]):[];
  const pinned=policy.reuseProposal && prior?.kind==='improvement'?readProposal(transaction,plan.project,prior.explorationId):undefined;
  if (policy.reuseProposal && (!pinned || fingerprint([pinned.evidenceSha256,pinned.report])!==policy.reuseProposal))
    throw new CoreError('CHANGE_CONFLICT','The pinned proposal changed.');
  if (policy.preview?.editScope) resolveScope(ports.assets,ports.method,{project:plan.project,agent:plan.agent,
    target:plan.target,goal:policy.budget.goal},[],policy.preview.editScope);
  const original = evaluation.verifyWorkspace(plan.evaluationId, scoped);
  const {recordOutcome,completed}=probeResults(execution);
  let current=round;
  const earlier=()=>report.batches.slice(0,-1).flatMap(revisions);
  const steps=report.budget.steps??1;
  async function repeatBaseline(repetitions:number) {
    if (!Number.isInteger(repetitions) || repetitions<1 || repetitions>steps) throw new CoreError('INVALID_ARGUMENT','Unexpected baseline repetition count.');
    if (report.selection || report.pendingSelection) return;
    const controls=report.controls??=[];
    for (let i=0;i<repetitions-1;i++) {
      if (signal.aborted) break;
      if (controls[i]?.trial) continue;
      const ref=await controlTrial(execution,'baseline/'+i,controls[i],c=>{controls[i]=c;},0);
      if (!ref && !signal.aborted) throw new CoreError('CHANGE_CONFLICT','Incomplete baseline repetition.');
    }
  }
  const earlierControls=()=>report.batches.slice(0,-1).flatMap(r=>originals(r).flatMap(c=>c.control?.trial?[c.control.trial]:[])??[]);
  function prepare(batch:AttemptBatch) {
    if (!note(batch.role) || !Number.isSafeInteger(batch.reserve) || batch.reserve<0)
      throw new CoreError('INVALID_ARGUMENT','Invalid method dispatch budget.');
    reservedCalls=batch.reserve;
    const origin=current.origin ? earlier().find(c=>sameTrial(assessed(c),current.origin!)) : undefined;
    const retained=current.origin && earlierControls().some(ref=>sameTrial(ref,current.origin!));
    if (current.origin && !retained && !origin)
      throw new CoreError('INVALID_RECORD','Invalid exploratory starting revision.');
    return prepareDispatch({...execution,findings,original,correctionAllowed:policy.capabilities.includes('evidence.correction'),
      parent:origin,registration,context,batch,
      pinned:pinned?.report.attempts[0],reusable:report.batches.length===1?reusable:[],binding:policy.sessionBinding,advise,registerRevision,branchCost,
      sessionCost:batch.session?sessionCost(batch.session):0,
      protect});
  }
  let start:string|null=original;
  const trials={
    checkpoint:()=>({closed:signal.aborted || !!(report.selection || report.pendingSelection || report.decision),
      cursor:structuredClone(current.cursor),completedSteps:report.completedSteps,
      origin:current.origin && attemptsOf(report).find(a=>sameTrial(a.evidence,current.origin!))?.attemptId}),
    progress(count:number) {
      if (!Number.isSafeInteger(count) || count<report.completedSteps || count>steps)
        throw new CoreError('INVALID_ARGUMENT','Invalid method progress.');
      report.completedSteps=count;
      checkpoint();
    },
    async dispatch(batch:AttemptBatch){
      if (signal.aborted) return;
      const request=prepare(batch);
      start=request.start;
      await request.run(current);
    },
    async probe(){
      if (signal.aborted) return;
      const controls=originals(current);
      if (!current.completed) for (const [i,d] of controls.entries()) {
        if (d.control?.trial) continue;
        const reserved=controls.length-i-1+revisions(current).filter(c=>!c.allocation).length+reservedCalls;
        await controlTrial(execution,'original/'+d.attemptId,d.control,c=>{d.control=c;},reserved);
        if (signal.aborted) return;
      }
      if (!current.completed) await probe(execution,current,start,branchCost,reservedCalls,recordOutcome);
      const tested=current.completed?revisions(current).filter(assessed):completed(current);
      if (signal.aborted) return;
      if (remaining()<=0) return;
      return Object.freeze({
        verified:Object.freeze([...tested.map(t=>t.attemptId),...controls.flatMap(c=>c.control?.trial?[c.attemptId]:[])]),
        trialCost:branchCost,
      });
    },
    advance(next:Parameters<ImprovementContext['checkpoint']['save']>[0]){
      if (signal.aborted) return;
      if (!current.completed || report.batches.length>=100 || !note(next.reason))
        throw new CoreError('INVALID_ARGUMENT','A new batch needs a completed predecessor and a reason.');
      current.reason=next.reason;
      const following:ExplorationBatch={requestId,calls:[],attempts:[],gaps:[],cursor:structuredClone(next.cursor)};
      if (next.origin) {
        const attempt=attemptsOf(report).find(a=>a.attemptId===next.origin);
        if (!attempt?.evidence) throw new CoreError('INVALID_ARGUMENT','Unverified starting trial.');
        following.origin=trialRef(attempt.evidence);
      }
      evaluation.verifyWorkspace(plan.evaluationId,scoped);
      current=following;
      report.batches.push(current);
      checkpoint();
    },
  };
  const fixture=plan.fixture && ports.assets.frozenCase(plan.project,plan.fixture);
  const request=trialRequest(plan,policy.budget,baseline,fixture,policy.preview?.editScope);
  const matches=(ref:import('../improver.js').FindingRef)=>policy.budget.findings?.some(item=>
    item.checkId===ref.checkId && item.findingId===ref.findingId)??false;
  const checks:ImprovementContext['checks']=policy.capabilities.includes('check.recheck') && ports.recheckFinding?{
    inspect:matches,
    recheck(attemptId,ref) {
      execution.check();
      if (signal.aborted) throw new CoreError('CANCELLED','Recheck interrupted.');
      const choice=revisions(current).find(c=>c.attemptId===attemptId);
      if (!choice || !ref || !matches(ref)) throw new CoreError('CHECK_CONFLICT','Unknown attempt or finding.');
      const {checkId,findingId}=ref;
      const existing=choice.rechecks?.find(item=>item.checkId===checkId && item.findingId===findingId);
      if (existing) return existing.passed;
      const operation=fingerprint([report.explorationId,attemptId,checkId,findingId]);
      const proof=ports.recheckFinding!({project:plan.project,checkId,findingId},operation,
        {changeId:choice.changeId,revision:choice.revision});
      (choice.rechecks??=[]).push({checkId,findingId,...proof});
      checkpoint();
      return proof.passed;
    },
  }:undefined;
  const outcome=await runImprover(ports.method,policy,{
    signal,checks,exploration:{...structuredClone(request),id:report.explorationId,options:structuredClone(policy.budget.options??{})},
    budget:{remaining:()=>({sessions:maxSessions-report.sessions,timeMs:remaining()})},
    evidence:{list:()=>structuredClone(request.feedback),history:()=>structuredClone(attemptsOf(report))},
    attempts:{progress:trials.progress},
    revisions:{register(batch){
      if ('finding' in batch || batch.session) throw new CoreError('INVALID_ARGUMENT','Expected a deterministic revision.');
      return trials.dispatch(batch);
    }},
    agents:policy.sessions.length?{sessionCost,invoke(batch){
      if (!batch.session) throw new CoreError('INVALID_ARGUMENT','Expected a declared session.');
      return trials.dispatch(batch);
    }}:undefined,
    evaluation:{baseline:repeatBaseline,probe:trials.probe},
    checkpoint:{load:trials.checkpoint,save:trials.advance},
  });
  current.reason=outcome.reason;
  for (const gap of outcome.gaps) if (!current.gaps.includes(gap)) current.gaps.push(gap);
  return outcome;
}

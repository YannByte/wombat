import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence, EvaluationReader } from '../service.js';
import type { EvaluateTask } from '@wombat/evaluation';
import type { WorkspaceService } from '@wombat/workspace';
import { proposer as proposalProfile, bindProposer, proposalFindings, type ImprovementContext } from './plan-exploration.js';
import {readImprovement} from './improvement-plan.js';
import {prepareProposals, actionable} from './propose.js';
import {executeRound} from './execute.js';
import {assess} from './evaluate.js';
import { heartbeat, requestControl, watchCancellation } from '@wombat/runtime';
import { CoreError, type Command, type ExplorationRound } from '@wombat/protocol/contracts';
import {InputPending,note} from '@wombat/runtime';
import { reviewedExploration } from './validation.js';
import { AwaitingAdvice, type Proposer, submitted } from './advice.js';
import { openExploration } from './exploration-record.js';
import {allocations,reviewMinimum} from '../batch.js';
import { type Strategy } from '../strategy.js';

type Request = Extract<Command, { action: 'exploration_run' | 'exploration_status' | 'exploration_cancel' | 'exploration_pause' | 'exploration_stop' | 'exploration_resume' | 'exploration_submit' }>;
type ExplorationServices = {
  strategy: Strategy;
  proposer: Proposer;
  registerRevision: WorkspaceService['proposeExploration'];
  evaluateTask: EvaluateTask;
};

type StateRequest=Extract<Request,{action:'exploration_status'|'exploration_cancel'|'exploration_pause'|'exploration_stop'}>;

export function explorationState(transaction:ImprovementStorage,evaluation:EvaluationEvidence,assets:WorkspaceService['assets'],request:StateRequest) {
  const {baseline}=request;
  const snapshot=openExploration(transaction,evaluation,baseline,undefined,undefined,request.action==='exploration_stop'?request.segmentId:undefined);
  const previous=reviewedExploration(transaction,assets,evaluation,snapshot.report);
  if (request.action==='exploration_status' ||
      request.action==='exploration_stop' && previous.status==='stopped' && previous.segmentId===request.segmentId) return previous;
  const plan=evaluation.readPlan(baseline.evaluationId);
  readImprovement(transaction,plan);
  requestControl(plan.project,transaction,request.action,request.segmentId,previous.status==='running'?previous.segmentId:undefined);
  return previous;
}

export async function explore(transaction: ImprovementStorage, evaluation: EvaluationReader, request: Request, ports: ImprovementContext, services: ExplorationServices,
  outer?: AbortSignal, progress?:(message:string)=>void) {
  const {strategy,proposer,registerRevision,evaluateTask}=services;
  const { baseline } = request;
  if (request.action==='exploration_status'||request.action==='exploration_cancel'||request.action==='exploration_pause'||request.action==='exploration_stop')
    return explorationState(transaction,evaluation,ports.assets,request);
  const snapshot=openExploration(transaction,evaluation,baseline);
  const previous=reviewedExploration(transaction,ports.assets,evaluation,snapshot.report);
  const frozen=evaluation.readPlan(baseline.evaluationId);
  const source=evaluation.taskInputs(frozen.evaluationId);
  const policy=readImprovement(transaction,frozen);
  const findings=proposalFindings(ports,frozen.project,frozen.agent,policy.budget);
  const submission=request.action==='exploration_submit'?request:undefined;
  if (submission && submitted(previous,submission)) return previous;
  if (request.action==='exploration_resume' && request.continueToken && request.continueToken!==previous.runState?.continueToken) return previous;
  const resume=request.action==='exploration_resume'?request.segmentId:undefined;
  if (resume && (previous.status!=='paused'||resume!==previous.segmentId)) return previous;
  const round=request.action==='exploration_run'?request:previous.rounds.at(-1);
  if (!round) throw new CoreError('CHANGE_CONFLICT','No paused exploration.');
  const {requestId,startFrom,reason}=round;
  const prior=previous.rounds.find(item=>item.requestId===requestId);
  const launching=previous.status==='ready'&&!prior || previous.status==='awaiting_review'&&prior || !!resume || !!submission;
  const assembly=ports.improvementSha256;
  let approval=snapshot.approval;
  if (launching) {
    if (frozen.assemblySha256!==ports.assemblySha256 ||
        policy.assemblySha256!==assembly)
      throw new CoreError('CHANGE_CONFLICT','The frozen bindings changed. Create another plan.');
    if (ports.authorize) {
      if (prior && !approval) throw new CoreError('CHANGE_CONFLICT','Missing original exploration approval.');
      const scope=prior&&approval?approval:{version:snapshot.version!,current:previous.current,sessions:previous.sessions};
      const {version,current,sessions}=scope;
      const id=ports.authorize({effects:['model','execute'],project:frozen.project,operation:'exploration.run',details:{
        request:{action:'exploration_run',baseline,requestId,startFrom,reason},plan:frozen,budget:policy.budget,version,current,sessions,findings,
        validation:policy.validation?.cases.map(item=>{
          const task=ports.assets.frozenCase(frozen.project,item,policy.validation?.suite);
          return {caseId:item.caseId,prompt:task.prompt,inputs:task.inputs,criteria:task.criteria,blind:task.blind};
        }),
        prompt:source.prompt,roles:['proposer','executor','grader','comparator','composer'],
        materials:['selected inputs','trace','deliverables','reviewed lessons','candidate revisions'],
        permissions:{executor:'isolated task workspace',review:'read-only evidence'},reflection:false,
      }},prior?approval?.id:undefined);
      approval={id,version,current,sessions};
    }
  }
  const {report,work}=openExploration(transaction, evaluation, baseline,{requestId,startFrom,reason},
    {version:snapshot.version!,resume,handoffId:submission?.handoffId,approval,assembly});
  if (!work) return reviewedExploration(transaction, ports.assets, evaluation, report);
  const { checkpoint, remaining, parent, registration } = work;
  const beat=heartbeat(checkpoint);
  const plan=frozen;
  const { maxRounds, maxSessions } = report.budget;
  const deadline = AbortSignal.timeout(Math.max(1,remaining()));
  const control=watchCancellation(plan.project,transaction,report.segmentId!,undefined,ports.trial.step);
  const cancellation=AbortSignal.any([control.signal,...outer?[outer]:[]]);
  const signal=AbortSignal.any([deadline,beat.signal,cancellation]);
  const pause=()=>{
    report.reason=control.reason();
    report.status=report.reason==='STOPPED'?'stopped':'paused';
    if (report.status==='stopped') {
      for (const grant of allocations(report)) grant.closed=true;
    }
    return report;
  };
  const propose=proposer(plan.project,{baseline:structuredClone(baseline),
    budget:{improverSource:report.budget.improverSource,composerSource:report.budget.composerSource}},submission);
  const proposerCost=report.budget.improverSource==='current'?0:1;
  const composerCost=report.budget.composerSource==='current'?0:1;
  const branchCost=1+Number(plan.criteria.some(rule=>rule.kind==='content'))+Number(!!plan.blind);
  let protectedSessions=0;
  let pendingChild=false;
  const reserveSession = () => {
    control.admit(plan.trialTimeoutMs);
    if (signal.aborted || remaining()<=0) throw new CoreError('CANCELLED', 'Exploration stopped.');
    if (report.sessions + protectedSessions >= maxSessions) throw new CoreError('SESSION_LIMIT', 'Exploration session budget exhausted.');
    report.sessions++;
    progress?.('session '+report.sessions+'/'+maxSessions);
    checkpoint();
    if (report.status !== 'running') throw new CoreError('EXPLORATION_EXPIRED', 'The exploration time budget is exhausted.');
  };
  const {readAgent,inspectCandidate}=ports;
  const scoped = { ...ports.trial,reviews:plan.reviews,checkCancellation:control.childBoundary,fixture:plan.fixture && {...plan.fixture,inputs:plan.inputs}, reviewerModel:plan.reviewerModel, parentRun:{kind:'exploration' as const,id:baseline.runId} };
  const stop = (reason: string) => { report.status = 'stopped'; report.reason = reason; };
  try {
    const profile={...plan,exploration:policy.budget};
    await evaluation.verifyAgent(plan,scoped,signal);
    const role=await bindProposer(transaction,readAgent,profile,signal);
    if (role?.fingerprint!==policy.proposerBinding) throw new CoreError('CHANGE_CONFLICT','Proposal agent changed.');
    const context=role && {...role,...proposalProfile(profile),timeoutMs:plan.trialTimeoutMs,signal,reserveSession};
    const original = evaluation.verifyWorkspace(plan.evaluationId, scoped);
    const repetitions=policy.validation?.cases.find(item=>item.caseId===plan.fixture?.caseId)?.repetitions??1;
    const shared={evaluation,plan,task:source,report,checkpoint,signal,progress,repetitions};
    const execution={...shared,inspectCandidate,reserveSession,validation:policy.validation,ports:{...ports,trial:scoped},cancellation,remaining,evaluateTask,check:control.check,
      pendingReview:()=>{pendingChild=true;}};
    const {verifyPrior,recordOutcome,evaluate}=assess(execution);
    if (parent) verifyPrior(parent);
    const proposals=prepareProposals({...shared,findings,ports:{...ports,trial:scoped},original,parent,registration,context,strategy,propose,
      registerRevision,branchCost,proposerCost,protect:sessions=>{protectedSessions=sessions;}});
    const compare=async (round:ExplorationRound)=>{
      await executeRound(execution,round,proposals.start,branchCost,recordOutcome);
      return evaluate(round);
    };
    const runRound = async (round: ExplorationRound) => {
      await proposals.batch(round);
      if (signal.aborted) return {round,repair:false};
      const tested=await compare(round);
      if (signal.aborted) return {round,repair:false};
      const cost=branchCost+reviewMinimum(report,plan,undefined,1,repetitions);
      const state=Object.freeze({
        goal:report.budget.goal,completed:round.candidates.length,
        verified:Object.freeze(tested.map(item=>item.choice.proposalId)),
        repairable:round.candidates.some(actionable),eligible:!!round.selection?.eligible.length,
        remainingRounds:maxRounds-report.rounds.length,sessions:maxSessions-report.sessions,
        repairCost:cost+proposerCost,composeCost:cost+composerCost,
      });
      if (signal.aborted || remaining()<=0 || state.remainingRounds<=0) return {round,repair:false};
      const next=strategy.next(state);
      if (!note(next.reason)) throw new CoreError('INVALID_ARGUMENT','Strategy must explain the next step.');
      round.strategyReason=next.reason;
      checkpoint();
      if (next.kind==='stop') return {round,repair:false};
      if (next.kind==='repair') {
        return {round,repair:state.sessions>=state.repairCost && !state.eligible && state.repairable};
      }
      if (next.kind!=='compose'||round.composition||next.parents.length!==2||new Set(next.parents).size!==2)
        throw new CoreError('INVALID_ARGUMENT','Invalid composition request.');
      const parents=next.parents.map(id=>{
        const parent=tested.find(item=>item.choice.proposalId===id);
        if (!parent) throw new CoreError('INVALID_ARGUMENT','Composition requires verified parents from this round.');
        return parent;
      });
      if (state.sessions<state.composeCost) return {round,repair:false};
      const combined=await proposals.compose(round,parents);
      if (!combined) return {round,repair:false};
      await compare(combined);
      return {round:combined,repair:false};
    };
    let current = work.round;
    for (;;) {
      const outcome=await runRound(current);
      current=outcome.round;
      if (!outcome.repair) break;
      evaluation.verifyWorkspace(plan.evaluationId, scoped);
      current = { requestId: current.requestId, reason: current.reason, startFrom: current.startFrom,
        attempts: [], candidates: [], gaps: [] };
      report.rounds.push(current);
      checkpoint();
    }
    evaluation.verifyWorkspace(plan.evaluationId, scoped);
    if (cancellation.aborted) return pause();
    if (signal.aborted) stop('EXPLORATION_EXPIRED');
    else if (report.sessions >= maxSessions) stop('SESSION_LIMIT');
    else if (!current.candidates.length) stop(current.gaps.find(gap=>['REVIEW_UNAVAILABLE','INSUFFICIENT_EVIDENCE'].includes(gap)) ?? 'NO_NEW_HYPOTHESIS');
    else if (!current.candidates.some(item => item.eligible) && !current.candidates.some(item=>item.direction==='combined' && current.selection?.eligible.length)) stop(current.selection?.eligible.length ? 'RETAIN_EARLIER' : 'RETAIN_BASELINE');
    else if (report.rounds.length >= maxRounds) stop('ROUND_LIMIT');
    else report.status = 'ready';
  } catch (error) {
    if (cancellation.aborted && error instanceof CoreError && error.code==='CANCELLED') return pause();
    if (error instanceof CoreError && error.code==='WORKSPACE_BUSY') {
      report.status='paused';
      report.reason=error.code;
      return report;
    }
    if (error instanceof AwaitingAdvice) {
      report.handoff=error.handoff;
      report.status='awaiting_proposal';
      report.reason='AWAITING_PROPOSAL';
      if (error.invalid) throw new CoreError('INVALID_ARGUMENT','The advice did not satisfy the frozen contract or evidence.');
      return report;
    }
    if (error instanceof InputPending) {
      // The unanswered role reserved a session but has not used it yet.
      if (!pendingChild) report.sessions--;
      report.status='awaiting_review';
      report.reason='AWAITING_REVIEW';
      return report;
    }
    if (error instanceof CoreError && ['CHANGE_CONFLICT', 'WORKSPACE_CONFLICT', 'CHANGE_UNVERIFIED'].includes(error.code)) {
      report.current=baseline;
    }
    stop(error instanceof CoreError ? error.code : 'EXPLORATION_FAILED');
    if (!(error instanceof CoreError)) throw error;
  } finally { control.close();beat.close();try {checkpoint();} finally {work.close();} }
  return reviewedExploration(transaction, ports.assets, evaluation, report);
}

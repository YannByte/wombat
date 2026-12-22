import {probeObservations} from '@wombat/evaluation';
import {runTrials,trialSessions} from './trial-ports.js';
import {selectDelivery,trialRef} from './selection.js';
import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence, EvaluationReader } from '../service.js';
import type { EvaluateTask } from '@wombat/evaluation';
import type { WorkspaceService } from '@wombat/workspace';
import { proposalFindings, type ImprovementPorts } from './plan-exploration.js';
import {readImprovement} from './improvement-plan.js';
import {requestControl,watchCancellation} from '@wombat/evaluation';
import {heartbeat} from '@wombat/runtime';
import { CoreError } from '@wombat/runtime/contracts';
import {InputPending} from '@wombat/runtime';
import { AwaitingAdvice, submitted } from './advice.js';
import { openExploration } from './exploration-record.js';
import {allocations} from '../batch.js';

type Request = Exclude<Extract<import('../operations.js').TaskRequest,{baseline:object}>,{action:'reflection'}>;
type ExplorationServices = {
  registerRevision: WorkspaceService['proposeExploration'];
  evaluateTask: EvaluateTask;
};

type StateRequest=Extract<Request,{action:'exploration_status'|'exploration_cancel'|'exploration_pause'|'exploration_stop'}>;

export function explorationState(transaction:ImprovementStorage,evaluation:EvaluationEvidence,request:StateRequest) {
  const {baseline}=request;
  const snapshot=openExploration(transaction,evaluation,baseline,undefined,undefined,request.action==='exploration_stop'?request.segmentId:undefined,request.planId);
  const previous=snapshot.report;
  if (request.action==='exploration_status' ||
      request.action==='exploration_stop' && previous.status==='stopped' && previous.segmentId===request.segmentId) return previous;
  const plan=evaluation.readPlan(request.planId??baseline.evaluationId);
  readImprovement(transaction,plan);
  requestControl(plan.project,transaction,request.action,request.segmentId,previous.status==='running'?previous.segmentId:undefined);
  return previous;
}

export async function explore(transaction: ImprovementStorage, evaluation: EvaluationReader, request: Request, ports: ImprovementPorts, services: ExplorationServices,
  outer?: AbortSignal, progress?:(message:string)=>void) {
  const {registerRevision,evaluateTask}=services;
  const {method}=ports;
  const { baseline } = request;
  if (request.action==='exploration_status'||request.action==='exploration_cancel'||request.action==='exploration_pause'||request.action==='exploration_stop')
    return explorationState(transaction,evaluation,request);
  const frozen=evaluation.readPlan(request.planId??baseline.evaluationId);
  if ('project' in request && transaction.files.projectRoot(request.project)!==frozen.project)
    throw new CoreError('CHANGE_CONFLICT','Select the original workspace.');
  const snapshot=openExploration(transaction,evaluation,baseline,undefined,undefined,undefined,request.planId);
  const previous=snapshot.report;
  const source=evaluation.taskInputs(frozen.evaluationId);
  const policy=readImprovement(transaction,frozen);
  const findings=proposalFindings(ports,frozen.project,frozen.agent,policy.budget);
  const submission=request.action==='exploration_submit'?request:undefined;
  if (submission && submitted(previous,submission)) return previous;
  if (request.action==='improvement_resume' && request.continueToken && request.continueToken!==previous.runState?.continueToken) return previous;
  const resume=request.action==='improvement_resume'?request.segmentId:undefined;
  if (resume && (previous.status!=='paused'||resume!==previous.segmentId)) return previous;
  const round=request.action==='improvement_start'?request:previous.batches.at(-1);
  if (!round) throw new CoreError('CHANGE_CONFLICT','No paused exploration.');
  const {requestId}=round;
  const prior=previous.batches.find(item=>item.requestId===requestId);
  const launching=previous.status==='ready'&&!prior || previous.status==='awaiting_review'&&prior || !!resume || !!submission;
  const assembly=ports.improvementSha256;
  let executionScope=snapshot.executionScope;
  if (launching) {
    if (method.id!==policy.method || method.revision!==policy.methodRevision || frozen.assemblySha256!==ports.assemblySha256 ||
        policy.assemblySha256!==assembly)
      throw new CoreError('CHANGE_CONFLICT','The frozen bindings changed. Create another plan.');
    if (ports.authorize) {
      if (prior && !executionScope) throw new CoreError('CHANGE_CONFLICT','Missing original exploration executionScope.');
      const scope=prior&&executionScope?executionScope:{version:snapshot.version!,current:previous.baseline,sessions:previous.sessions};
      const {version,current,sessions}=scope;
      const sha256=ports.authorize({effects:['read','asset','model','execute'],project:frozen.project,operation:'improvement.start',
        bindings:{models:[frozen.model,frozen.reviewerModel,policy.budget.improverModel],sessions:policy.budget.maxSessions},details:{
        request:{action:'improvement_start',baseline,requestId},plan:frozen,budget:policy.budget,version,current,sessions,findings,
        prompt:source.prompt,roles:[...policy.sessions,'executor',...!frozen.probeOnly && frozen.reviews?.content?['grader']:[],...frozen.reviews?.blind?['comparator']:[]],
        materials:['selected inputs','trace','deliverables','reviewed lessons','candidate revisions','completed attempts, assessment history and selections'],
        permissions:{executor:'isolated task workspace',review:'read-only evidence'},reflection:false,
      }},prior?executionScope?.sha256:undefined);
      executionScope={sha256,version,current,sessions};
    }
  }
  const {report,work}=openExploration(transaction, evaluation, baseline,{requestId},
    {version:snapshot.version!,resume,handoffId:submission?.handoffId,executionScope,assembly},undefined,request.planId);
  if (!work) return report;
  const { checkpoint, remaining, registration } = work;
  const beat=heartbeat(checkpoint);
  const plan=frozen;
  const { maxSessions } = report.budget;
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
  let protectedSessions=0;
  let pendingChild=false;
  const reserveSession = (timeoutMs=plan.trialTimeoutMs) => {
    control.admit(timeoutMs);
    if (signal.aborted || remaining()<=0) throw new CoreError('CANCELLED', 'Exploration stopped.');
    if (report.sessions + protectedSessions >= maxSessions) throw new CoreError('SESSION_LIMIT', 'Exploration session budget exhausted.');
    report.sessions++;
    progress?.('session '+report.sessions+'/'+maxSessions);
    checkpoint();
    if (report.status !== 'running') throw new CoreError('EXPLORATION_EXPIRED', 'The exploration time budget is exhausted.');
  };
  const {inspectCandidate}=ports;
  const scoped = { ...ports.trial,reviewPlanId:request.planId,reviews:plan.reviews,checkCancellation:control.childBoundary,fixture:plan.fixture && {...plan.fixture,inputs:plan.inputs}, reviewerModel:plan.reviewerModel, parentRun:{kind:'exploration' as const,id:baseline.runId} };
  const stop = (reason: string) => { report.status = 'stopped'; report.reason = reason; };
  try {
    const shared={evaluation,plan,task:source,report,checkpoint,signal,progress};
    const execution={...shared,inspectCandidate,reserveSession,ports:{...ports,trial:scoped},cancellation,remaining,evaluateTask,check:control.check,
      pendingReview:()=>{pendingChild=true;}};
    // Once the method hands off the pool, recovery only completes the owner's
    // outstanding comparison. Never reopen search.
    if (!report.decision) {
      const {decision:outcome,candidates}=await runTrials(transaction,execution,work.round,{
        policy,registration,registerRevision,findings,submission,
        protect(sessions){protectedSessions=sessions;},
      });
      if (outcome.kind==='review') throw new CoreError('CHANGE_UNVERIFIED','Unexpected static decision.');
      if (cancellation.aborted) return pause();
      if (outcome.kind==='verify' && plan.probeOnly) {
        const choice=work.round.attempts.find(a=>a.attemptId===outcome.attempt);
        if (!choice || !('probe' in choice) || !choice.probe) throw new CoreError('CHANGE_UNVERIFIED','Missing probe.');
        const {base,trial}=evaluation.probeEvidence(choice.probe,baseline);
        report.observations=probeObservations(plan.criteria,base,trial);
        for (const item of report.observations) if (item.outcome==='unconfirmed') work.round.gaps.push('UNCONFIRMED:'+item.criterionId);
      }
      report.decision=outcome.kind;
      report.nominations=[...candidates];
      if (outcome.kind==='select') {
        report.pendingSelection={pool:outcome.deliveries.map(trialRef),attempts:[]};
        checkpoint();
      }
    }
    if (!signal.aborted && report.pendingSelection) {
      const {pool:refs,attempts}=report.pendingSelection;
      const delivery=await evaluation.compareDeliveries(baseline,refs,attempts,{...scoped,reserveSession},signal,report.budget.deliveryChecks,method.deliveryInstructions);
      if (!signal.aborted) {
        if (!delivery || 'gap' in delivery) {
          if (report.sessions>=maxSessions) stop('SESSION_LIMIT');
          else {report.status='paused'; report.reason=delivery?.gap??'COMPARISON_UNAVAILABLE';}
          return report;
        }
        report.selection=selectDelivery(report,delivery,evaluation);
        delete report.pendingSelection;
        checkpoint();
      }
    }
    evaluation.verifyWorkspace(plan.evaluationId, scoped);
    if (cancellation.aborted) return pause();
    if (signal.aborted) stop('EXPLORATION_EXPIRED');
    else if (report.selection) stop(report.selection?.selected?'DELIVERY_SELECTED':report.selection?.reason??'NO_DELIVERY');
    else if (report.decision==='verify') stop('TRIAL_READY');
    else if (report.sessions >= maxSessions) stop('SESSION_LIMIT');
    else if (!report.batches.some(b=>b.attempts.some(a=>'revision' in a))) {
      // Skipped attempts spend nothing. Keep the evidence gap even if the
      // remaining sessions cannot fund another trial and its required reviews.
      const gap=report.batches.at(-1)!.gaps.find(g=>g==='REVIEW_UNAVAILABLE'||g==='INSUFFICIENT_EVIDENCE');
      stop(report.sessions+trialSessions(plan)>maxSessions?'SESSION_LIMIT':gap??'NO_CANDIDATE');
    }
    else stop('RETAIN_BASELINE');
  } catch (error) {
    if (cancellation.aborted && error instanceof CoreError && error.code==='CANCELLED') return pause();
    if (error instanceof CoreError && (error.code==='ROLE_TIMEOUT' || error.code==='WORKSPACE_BUSY' || report.pendingSelection &&
        ['CAPABILITY_UNAVAILABLE','MODEL_PROFILE_UNCONFIRMED','MODEL_PROFILE_UNSUPPORTED','ISOLATION_UNCONFIRMED'].includes(error.code))) {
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
    stop(error instanceof CoreError ? error.code : 'EXPLORATION_FAILED');
    if (!(error instanceof CoreError)) throw error;
  } finally { control.close();beat.close();try {checkpoint();} finally {work.close();} }
  return report;
}

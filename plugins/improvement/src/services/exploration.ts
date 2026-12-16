import {invokeTaskMethod} from './method-run.js';
import {selectDelivery,trialRef} from './selection.js';
import type {ImprovementStorage} from '../storage.js';
import type { EvaluationEvidence, EvaluationReader } from '../service.js';
import type { EvaluateTask } from '@wombat/evaluation';
import type { WorkspaceService } from '@wombat/workspace';
import { proposalFindings, type ImprovementPorts } from './plan-exploration.js';
import {readImprovement} from './improvement-plan.js';
import { heartbeat, requestControl, watchCancellation } from '@wombat/runtime';
import { CoreError, type Command } from '@wombat/protocol/contracts';
import {fingerprint,InputPending} from '@wombat/runtime';
import { reviewedExploration,finalize } from './validation.js';
import { AwaitingAdvice, submitted } from './advice.js';
import { permittedTrials, openExploration } from './exploration-record.js';
import {allocations} from '../batch.js';

type Request = Extract<Command, { action: 'exploration_run' | 'exploration_status' | 'exploration_cancel' | 'exploration_pause' | 'exploration_stop' | 'exploration_resume' | 'exploration_submit' }>;
type ExplorationServices = {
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

export async function explore(transaction: ImprovementStorage, evaluation: EvaluationReader, request: Request, ports: ImprovementPorts, services: ExplorationServices,
  outer?: AbortSignal, progress?:(message:string)=>void) {
  const {registerRevision,evaluateTask}=services;
  const {method}=ports;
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
  const round=request.action==='exploration_run'?request:previous.batches.at(-1);
  if (!round) throw new CoreError('CHANGE_CONFLICT','No paused exploration.');
  const {requestId}=round;
  const prior=previous.batches.find(item=>item.requestId===requestId);
  const launching=previous.status==='ready'&&!prior || previous.status==='awaiting_review'&&prior || !!resume || !!submission;
  const policyForTask=method.task;
  if (!policyForTask) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing task policy.');
  const assembly=ports.improvementSha256;
  let approval=snapshot.approval;
  if (launching) {
    if (method.id!==policy.method || frozen.assemblySha256!==ports.assemblySha256 ||
        policy.assemblySha256!==assembly)
      throw new CoreError('CHANGE_CONFLICT','The frozen bindings changed. Create another plan.');
    if (ports.authorize) {
      if (prior && !approval) throw new CoreError('CHANGE_CONFLICT','Missing original exploration approval.');
      const scope=prior&&approval?approval:{version:snapshot.version!,current:previous.baseline,sessions:previous.sessions};
      const {version,current,sessions}=scope;
      const id=ports.authorize({effects:['model','execute'],project:frozen.project,operation:'exploration.run',details:{
        request:{action:'exploration_run',baseline,requestId},plan:frozen,budget:policy.budget,version,current,sessions,findings,
        validation:policy.validation?.cases.map(item=>{
          const task=ports.assets.frozenCase(frozen.project,item,policy.validation?.suite);
          return {caseId:item.caseId,prompt:task.prompt,inputs:task.inputs,criteria:task.criteria,blind:task.blind};
        }),
        prompt:source.prompt,roles:[...policy.sessions,'executor','grader','comparator'],
        materials:['selected inputs','trace','deliverables','reviewed lessons','candidate revisions','completed attempts, assessment history and selections'],
        permissions:{executor:'isolated task workspace',review:'read-only evidence'},reflection:false,
      }},prior?approval?.id:undefined);
      approval={id,version,current,sessions};
    }
  }
  const {report,work}=openExploration(transaction, evaluation, baseline,{requestId},
    {version:snapshot.version!,resume,handoffId:submission?.handoffId,approval,assembly});
  if (!work) return reviewedExploration(transaction, ports.assets, evaluation, report);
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
  const reserveSession = () => {
    control.admit(plan.trialTimeoutMs);
    if (signal.aborted || remaining()<=0) throw new CoreError('CANCELLED', 'Exploration stopped.');
    if (report.sessions + protectedSessions >= maxSessions) throw new CoreError('SESSION_LIMIT', 'Exploration session budget exhausted.');
    report.sessions++;
    progress?.('session '+report.sessions+'/'+maxSessions);
    checkpoint();
    if (report.status !== 'running') throw new CoreError('EXPLORATION_EXPIRED', 'The exploration time budget is exhausted.');
  };
  const {inspectCandidate}=ports;
  const scoped = { ...ports.trial,reviews:plan.reviews,checkCancellation:control.childBoundary,fixture:plan.fixture && {...plan.fixture,inputs:plan.inputs}, reviewerModel:plan.reviewerModel, parentRun:{kind:'exploration' as const,id:baseline.runId} };
  const stop = (reason: string) => { report.status = 'stopped'; report.reason = reason; };
  try {
    const repetitions=policy.validation?.cases.find(item=>item.caseId===plan.fixture?.caseId)?.repetitions??1;
    const shared={evaluation,plan,task:source,report,checkpoint,signal,progress,repetitions};
    const execution={...shared,inspectCandidate,reserveSession,validation:policy.validation,ports:{...ports,trial:scoped},cancellation,remaining,evaluateTask,check:control.check,
      pendingReview:()=>{pendingChild=true;}};
    // Once the method hands off the pool, recovery only completes the owner's
    // outstanding comparison or independent verification. Never reopen search.
    if (!report.pendingSelection && !report.selection && !report.final) {
      const outcome=await invokeTaskMethod(transaction,execution,work.round,{
        policy,policyForTask,registration,registerRevision,findings,submission,
        protect(sessions){protectedSessions=sessions;},
      });
      if (!signal.aborted && outcome.verify) {
        report.final={attemptId:outcome.verify,status:'pending',reason:'PENDING_VALIDATION'};
        checkpoint();
      }
      if (!signal.aborted && outcome.deliveries) {
        const permitted=permittedTrials(report,policy.deliveryRoles);
        const refs=outcome.deliveries.map(trialRef);
        if (new Set(refs.map(t=>t.trialId)).size!==refs.length ||
            refs.some(t=>!permitted.some(p=>fingerprint(p)===fingerprint(t))))
          throw new CoreError('CHANGE_CONFLICT','The method returned unregistered trials.');
        report.pendingSelection={pool:refs,attempts:[]};
        checkpoint();
      }
    }
    if (!signal.aborted && report.pendingSelection) {
      const {pool:refs,attempts}=report.pendingSelection;
      const delivery=await evaluation.compareDeliveries(baseline,refs,attempts,{...scoped,reserveSession},signal,report.budget.deliveryChecks);
      if (!signal.aborted) {
        if (!delivery || 'gap' in delivery) {
          if (report.sessions>=maxSessions) stop('SESSION_LIMIT');
          else {report.status='paused'; report.reason=delivery?.gap??'COMPARISON_UNAVAILABLE';}
          return report;
        }
        report.selection=selectDelivery(report,delivery);
        delete report.pendingSelection;
        checkpoint();
      }
    }
    if (!signal.aborted) {
      try {
        await finalize(ports.assets,evaluation,{...execution,plan:{...plan,validation:policy.validation},evaluate:evaluateTask});
      } catch (error) {
        if (error instanceof InputPending) pendingChild=true;
        throw error;
      }
    }
    evaluation.verifyWorkspace(plan.evaluationId, scoped);
    if (cancellation.aborted) return pause();
    if (signal.aborted) stop('EXPLORATION_EXPIRED');
    else if (report.selection) stop(report.selection?.selected?'DELIVERY_SELECTED':report.selection?.reason??'NO_DELIVERY');
    else if (report.recommendation) stop('REVISION_VERIFIED');
    else if (report.sessions >= maxSessions) stop('SESSION_LIMIT');
    else if (!report.batches.some(b=>b.attempts.some(a=>'revision' in a))) stop(report.batches.at(-1)!.gaps.find(gap=>['REVIEW_UNAVAILABLE','INSUFFICIENT_EVIDENCE'].includes(gap)) ?? 'NO_CANDIDATE');
    else stop('RETAIN_BASELINE');
  } catch (error) {
    if (cancellation.aborted && error instanceof CoreError && error.code==='CANCELLED') return pause();
    if (error instanceof CoreError && (error.code==='WORKSPACE_BUSY' || report.pendingSelection &&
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
    if (error instanceof CoreError && ['CHANGE_CONFLICT', 'WORKSPACE_CONFLICT', 'CHANGE_UNVERIFIED'].includes(error.code)) {
      delete report.recommendation;
      if (report.final) report.final={status:'unverified',reason:error.code};
    }
    stop(error instanceof CoreError ? error.code : 'EXPLORATION_FAILED');
    if (!(error instanceof CoreError)) throw error;
  } finally { control.close();beat.close();try {checkpoint();} finally {work.close();} }
  return reviewedExploration(transaction, ports.assets, evaluation, report);
}

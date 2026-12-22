import {commandEvidence} from './command-evidence.js';
import {failedGate,gradeTrial,judgeTrial} from './verdict.js';
import {reviewPair} from './blind-review.js';
import {reviewMaterials} from './review-input.js';
import {taskRowUsage,missing} from './trial-usage.js';
import type {EvaluationStorage} from '../storage.js';
import {reviewer} from './model-settings.js';
import {fingerprint,settings} from '@wombat/runtime';
import {requestControl,stopRequested,watchCancellation} from './run-control.js';
import {digest, elapsed, heartbeat, interruptedElapsed, isMissing, renew} from '@wombat/runtime';
import { CoreError, type EvaluationPlan, type EvaluationTrial } from '../contracts.js';
import { assessedTrial, sameAssessment, sealAssessment } from './assessment.js';
import { snapshotPath } from '@wombat/workspace';
import { collectInputs, entryText, variantInputs } from './task-files.js';
import { verifyRecordedFiles } from './overlay.js';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {InputPending} from '@wombat/runtime';
import { compare, comparableProfiles } from './judgement.js';
import { archiveTrace, artifactsIntact, clearTrial, captureArtifact,outputs,sandbox, safeFile } from './task-files.js';
import { createPlan, referencedBaseline, verifyAgent,verifyReviewer, verifyWorkspace, type EvaluationPorts } from './task-plan.js';
import { selectRun as select, conflict, invalid, readEvaluation, replan, result, saveEvaluation, updateEvaluation, type EvaluationRecord, type EvaluationRequest, type RunRecord, type RuntimeRequest, type TrialReference } from './records.js';

const now = () => new Date().toISOString();
const failedLease = () => conflict('The active evaluation worker changed.');

function interruptedChecks(plan:EvaluationPlan):EvaluationTrial['criteria'] {
  return plan.criteria.map(item=>({criterionId:item.id,...(item.mandatory===false?{mandatory:false}:{}),status:'unconfirmed',evidence:'insufficient',
    artifactPath:item.kind==='command'?undefined:item.path,reason:'Execution was interrupted before evidence was complete.'}));
}

function reconcile(transaction: EvaluationStorage, record: EvaluationRecord): void {
  const run = record.runs.at(-1);
  const lease = run?.lease;
  if (!run || !lease || transaction.leases.live(record.plan.project,lease)) return;
  const trial = run.trials.at(-1);
  if (trial?.status === 'running') {
    trial.status = 'interrupted';
    trial.finishedAt = now();
    trial.reason = 'EVALUATION_WORKER_LOST';
    trial.artifacts = outputs(record.plan).map(name=>captureArtifact(transaction.files,record.plan,trial.trialId,name,true));
    trial.criteria = interruptedChecks(record.plan);
  }
  run.usage=taskRowUsage([run]);
  run.elapsedMs = interruptedElapsed(lease);
  const stopped=transaction(transaction.files.open(record.plan.project),db=>stopRequested(db,run.segmentId));
  const expired=run.elapsedMs>=lease.timeoutMs;
  run.status = stopped?'stopped':expired?'failed':'interrupted';
  run.recoverable = !stopped&&!expired;
  run.reason = stopped?'STOPPED':expired?'EVALUATION_TIMEOUT':'EVALUATION_WORKER_LOST';
  delete run.lease;
  saveEvaluation(transaction, record);
  if (trial) clearTrial(transaction.files, trial.trialId);
}

function signature(request: RuntimeRequest): string {
  return digest(JSON.stringify([request.action, request.action === 'evaluation_resume' ? request.runId : null]));
}

export function recordedRun(transaction: EvaluationStorage, request: RuntimeRequest) {
  const record=readEvaluation(transaction, request.evaluationId);
  return record.requests.find(item=>item.id===request.requestId && item.signature===signature(request))?.runId;
}

function existingRequest(record: EvaluationRecord, request: RuntimeRequest): RunRecord | undefined {
  if (request.action==='evaluation_resume' && request.continueToken) {
    const target=select(record,request.runId)!;
    if (request.continueToken!==target.runState?.continueToken) return target;
  }
  const recorded = record.requests.find(item => item.id === request.requestId);
  if (recorded) {
    if (recorded.signature !== signature(request)) throw conflict('That evaluation request ID was used with different inputs.');
    return select(record, recorded.runId);
  }
  const latest = record.runs.at(-1);
  if (request.action === 'evaluation_run') return latest;
  if (!latest) throw conflict('Start an evaluation before requesting a recovery or rerun.');
  if (latest.status === 'awaiting_review' && request.action!=='evaluation_resume') throw conflict('Resume the pending review first.');
  if (latest.status === 'running') throw conflict('The evaluation already has an active run.');
  if (request.action === 'evaluation_resume') {
    const target = select(record, request.runId);
    if (target !== latest || !latest.recoverable || !['failed', 'cancelled', 'interrupted', 'awaiting_review'].includes(latest.status)) {
      throw conflict('The selected run is not recoverable.');
    }
  }
  return undefined;
}

function recordRequest(transaction: EvaluationStorage, record: EvaluationRecord, request: RuntimeRequest, run: RunRecord,claimed=false): void {
  if (record.requests.some(item => item.id === request.requestId)) return;
  if (record.requests.length >= 64) throw new CoreError('RESOURCE_LIMIT', 'The plan has reached its request history limit.');
  record.requests.push({ id: request.requestId, signature: signature(request), runId: run.runId });
  saveEvaluation(transaction, record,undefined,claimed);
}

function latestCompleted(run: RunRecord, specId: string): EvaluationTrial | undefined {
  const previous = run.trials.filter(item => item.specId === specId).at(-1);
  return previous?.status === 'completed' ? previous : undefined;
}

function newRun(record: EvaluationRecord): RunRecord {
  if (record.runs.length >= 8) throw new CoreError('RESOURCE_LIMIT', 'The plan has reached its run history limit.');
  return { runId: randomUUID(), sessions:0,status: 'running', startedAt: now(), elapsedMs: 0, trials: [],
    reusedTrialIds: [], pendingSpecIds: record.plan.specs.map(spec => spec.specId), comparisons: [] };
}

function claim(transaction: EvaluationStorage, record: EvaluationRecord, request: RuntimeRequest,executionScopeSha256?:string) {
  reconcile(transaction, record);
  const existing = existingRequest(record, request);
  if (existing) {
    if (request.action!=='evaluation_resume'||!request.continueToken) recordRequest(transaction, record, request, existing);
    return { response: result(record.plan, existing) };
  }
  const resumed = request.action === 'evaluation_resume';
  const run = resumed ? select(record, request.runId)! : newRun(record);
  const external = referencedBaseline(transaction, record.plan);
  const reusedTrialIds: string[] = external ? [external.trialId] : [];
  const pendingSpecIds = record.plan.specs.filter(spec => {
    const previous = latestCompleted(run, spec.specId);
    if (!previous) return true;
    if (!artifactsIntact(transaction.files, previous)) {
      previous.reason = 'ARTIFACT_FINGERPRINT_CHANGED';
      return true;
    }
    reusedTrialIds.push(previous.trialId);
    return false;
  }).map(spec => spec.specId);
  if (pendingSpecIds.length > record.plan.maxAttempts - run.trials.length ||
      (pendingSpecIds.length > 0 && run.elapsedMs + 1000 > record.plan.runTimeoutMs)) {
    throw conflict('The frozen run has insufficient budget for the remaining trials.');
  }
  if (pendingSpecIds.length) {
    delete run.blind;
    delete run.attempts;
  }
  const lease=transaction.leases.acquire(record.plan.project,run.elapsedMs,record.plan.runTimeoutMs);
  Object.assign(run, { segmentId:digest(lease.id),executionScopeSha256,status: 'running', lease, reusedTrialIds, pendingSpecIds,
    comparisons: [], reason: undefined, recoverable: undefined, candidate: undefined });
  if (!resumed) record.runs.push(run);
  try { recordRequest(transaction, record, request, run,true); }
  catch (error) { transaction.leases.release(lease); throw error; }
  return { run, lease, pendingSpecIds };
}

function editOwned<T>(transaction: EvaluationStorage, plan: EvaluationPlan, runId: string, leaseId: string, edit: (run: RunRecord, record: EvaluationRecord) => T): T {
  return updateEvaluation(transaction, plan.evaluationId, record => {
    const run = select(record, runId)!;
    if (run.lease?.id !== leaseId || !transaction.leases.live(plan.project,run.lease) || !renew(run.lease)) throw failedLease();
    run.elapsedMs=run.lease.lastElapsed;
    const modified = edit(run, record);
    saveEvaluation(transaction, record);
    return modified;
  });
}

function addVerdicts(transaction: EvaluationStorage, plan: EvaluationPlan, run: RunRecord) {
  const candidate = latestCompleted(run, 'candidate');
  const ref = (trial: EvaluationTrial) => sealAssessment(plan,run,trial).reference;
  const base = plan.baseline ? referencedBaseline(transaction, plan) : latestCompleted(run, 'baseline');
  if ((base && !artifactsIntact(transaction.files, base)) || (candidate && !artifactsIntact(transaction.files, candidate))) {
    throw conflict('Trial artifacts changed before comparison.');
  }
  if (plan.probeOnly && plan.parentRun?.kind==='exploration') {
    const trial=candidate??base;
    if (!trial || trial.specId!==(plan.mode==='baseline'?'baseline':'candidate')) throw replan();
    const reference={evaluationId:plan.evaluationId,runId:run.runId,trialId:trial.trialId};
    run.probe={reference,sha256:fingerprint({reference,snapshot:plan.snapshotSha256,trial})};
    run.baseline=plan.baseline;
    return;
  }
  if (base) run.baseline = plan.baseline ?? ref(base);
  if (!candidate) return;
  run.candidate = ref(candidate);
  if (base && !plan.probeOnly) run.comparisons = compare(plan.criteria, { ref: plan.baseline ?? ref(base), trial: base }, { ref: ref(candidate), trial: candidate });
}

async function start(transaction: EvaluationStorage, request: RuntimeRequest, ports: EvaluationPorts, outer?: AbortSignal) {
  if (!request.requestId.trim() || /[\x00-\x1f\x7f]/.test(request.requestId)) throw invalid('Supply a nonempty evaluation request ID.');
  const queued = updateEvaluation(transaction, request.evaluationId, record => {
    reconcile(transaction, record);
    const existing = existingRequest(record, request);
    if (!existing) return { record };
    if (request.action!=='evaluation_resume'||!request.continueToken) recordRequest(transaction, record, request, existing);
    return { response: result(record.plan, existing) };
  });
  if (queued.response) return queued.response;
  const original = queued.record!;
  const plan = original.plan;
  if (plan.parentRun && (!ports.sessionAllowance || plan.parentRun.id!==ports.parentRun?.id ||
      plan.parentRun.kind!==ports.parentRun.kind)) throw conflict('Resume the parent run to continue a child evaluation.');
  const execute=ports.execute;
  if (!execute) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing task runner.');
  const {binding}=await verifyAgent(plan, ports, outer);
  const review=!plan.probeOnly && (plan.criteria.some(item=>item.kind==='content') || plan.mode==='compare' && plan.blind)
    ? await verifyReviewer(plan,ports,outer):undefined;
  const { candidate, inputs, mounted } = verifyWorkspace(transaction.files, original, ports);
  if (outer?.aborted) throw new CoreError('CANCELLED', 'Evaluation was cancelled before execution.');
  let executionScopeSha256:string|undefined;
  if (ports.authorize && !plan.parentRun) {
    const past=request.action==='evaluation_resume'?select(original,request.runId):undefined;
    const first=past && original.requests.find(entry=>entry.runId===past.runId);
    const rerun=first ? first.signature===signature({action:'evaluation_rerun',evaluationId:plan.evaluationId,requestId:first.id})
      : request.action==='evaluation_rerun';
    if (past && (!past.executionScopeSha256||!first)) throw conflict('This run has no matching execution scope.');
    executionScopeSha256=ports.authorize({effects:['model','execute'],project:plan.project,operation:rerun?'evaluation.rerun':'evaluation.run',
    bindings:{models:[plan.model,plan.reviewerModel],sessions:plan.maxSessions},details:{
      requestId:first?.id??request.requestId,plan,prompt:original.request.prompt,
      roles:['executor',...plan.criteria.some(rule=>rule.kind==='content')?['grader']:[],...plan.blind?['comparator']:[]],
      permissions:{executor:'isolated task workspace',review:'read-only evidence'},reflection:false,
    }},past?.executionScopeSha256);
  }
  const claimed = updateEvaluation(transaction, plan.evaluationId, record => {
    if (JSON.stringify(record.plan)!==JSON.stringify(plan)) throw failedLease();
    return claim(transaction, record, request,executionScopeSha256);
  });
  if (claimed.response) return claimed.response;
  const { run, lease, pendingSpecIds } = claimed;
  if (!run || !lease || !pendingSpecIds) throw failedLease();
  const commit = <T>(edit: (current: RunRecord) => T) => editOwned(transaction, plan, run.runId, lease.id, edit);
  const remainingMs=Math.max(1,plan.runTimeoutMs-lease.previousElapsed);
  const deadline=performance.now()+remainingMs;
  const budget=AbortSignal.timeout(remainingMs);
  const beat=heartbeat(()=>commit(()=>{}));
  const control=watchCancellation(plan.project,transaction,run.segmentId!,ports.checkCancellation,ports.step);
  const cancellation=AbortSignal.any([control.signal,...outer?[outer]:[]]);
  const executionSignal = AbortSignal.any([beat.signal,budget,cancellation]);
  try {
    let state: RunRecord['status'] = 'completed';
    let reason: string | undefined;
    let recoverable = false;
    let started = false;
    const reserveSession = () => {
      control.admit(plan.trialTimeoutMs);
      const cap=Math.min(plan.maxSessions,ports.sessionAllowance??Infinity);
      if (executionSignal.aborted) throw new CoreError('CANCELLED','Evaluation stopped.');
      commit(current=>{
        if (current.sessions>=cap) throw new CoreError('SESSION_LIMIT','The session budget is exhausted.');
        current.sessions++;
      });
    };
    const context = review && { ...review,...reviewer(plan), timeoutMs: plan.trialTimeoutMs, signal: executionSignal, reserveSession };

    const reviewTrial = async (archived: EvaluationTrial) => {
      const persist=(pending:boolean)=>{
        commit(current => {
          const trial = current.trials.find(item => item.trialId === archived.trialId)!;
          trial.criteria = archived.criteria;
          trial.attempts = archived.attempts;
          trial.reviewPending = pending || undefined;
        });
      };
      if (plan.probeOnly || !plan.criteria.some(item => item.kind === 'content')) return;
      try {
        if (!context) throw replan();
        const base=context.session.reviewFiles && archived.specId==='candidate'
          ? plan.baseline ? referencedBaseline(transaction, plan) : latestCompleted(commit(current=>current),'baseline')
          : undefined;
        const verdict=await gradeTrial(ports.scorer,context,reviewMaterials(transaction.files,original,archived,base),archived,base,patch=>{
          Object.assign(archived,patch);
          persist(true);
        });
        if (verdict) Object.assign(archived,verdict.patch);
        if (verdict?.pending) throw new InputPending();
      }
      finally {
        persist(executionSignal.aborted || archived.criteria.some(row=>row.reviews?.at(-1)?.disputed));
      }
    };
    try {
      for (const trial of run.trials) {
        if (run.reusedTrialIds.includes(trial.trialId) && (request.action === 'evaluation_resume' && original.runs.at(-1)?.status === 'awaiting_review' || !trial.attempts?.length || trial.attempts.at(-1)?.reason === 'CANCELLED' || trial.reviewPending)) {
          await reviewTrial(trial);
        }
      }
      for (const specId of pendingSpecIds) {
        if (executionSignal.aborted) break;
        const spec = plan.specs.find(item => item.specId === specId)!;
        // Recheck frozen inputs before each session, using the previously captured bytes for the copy.
        verifyWorkspace(transaction.files, original, ports);
        if (started) await verifyAgent(plan, ports, executionSignal);
        started = true;
        // Reserve before publishing a running trial, including when a step must yield.
        const invocation={
          signal:executionSignal,deadline:Math.min(deadline,performance.now()+plan.trialTimeoutMs),
          step:ports.step,budget:{reserveSession},
        } satisfies import('@wombat/runtime').RunContext;
        invocation.budget.reserveSession();
        const trialId = transaction.files.workspaceRecordId(plan.project);
        commit(current => {
          const previous = current.trials.filter(item => item.specId === specId).at(-1);
          current.trials.push({ trialId, specId, ...(previous ? { previousTrialId: previous.trialId } : {}),
            status: 'running', startedAt: now(), artifacts: [], criteria: [] });
        });
        const baseline=spec.variant==='baseline';
        const paths=Object.freeze(outputs(plan));
        const captured=new Map<string,string>();
        let receipt:string|undefined;
        let commands:ReturnType<typeof commandEvidence>=[];
        const execution=await execute({
          agent:plan.agent,model:plan.model,settings:settings(plan),binding:structuredClone(binding),
          task:{prompt:original.request.prompt,inputs:variantInputs(inputs,candidate,baseline).map(input=>({...input,bytes:Buffer.from(input.bytes)})),outputs:paths},
          harness:{target:plan.target,text:entryText(candidate,baseline),
            components:candidate.additionalFiles?.flatMap(file=>{
              const text=baseline?file.before:file.after;
              return file.session && text!==null?[{path:file.path,text,sha256:digest(text)}]:[];
            })},
          environment:{binding:structuredClone(plan.environment!),project:plan.project,
            reviewInputs:!!(plan.reviews?.content||plan.reviews?.blind||plan.probeOnly),overlay:structuredClone(mounted),timeoutMs:plan.trialTimeoutMs},
        },{
          signal:invocation.signal,deadline:invocation.deadline,step:invocation.step,location:sandbox(transaction.files,trialId),
          capture(name,partial) {
            if (!paths.includes(name) || captured.has(name)) throw replan();
            const artifact=captureArtifact(transaction.files,plan,trialId,name,partial);
            captured.set(name,fingerprint(artifact));
            return artifact;
          },
          seal:(turn,environmentSha256,inputViews)=>{
            if (receipt) throw replan();
            const trace=archiveTrace(transaction.files,trialId,turn,inputs,plan.target,
              entryText(candidate,baseline),environmentSha256,inputViews,candidate.additionalFiles,baseline);
            commands=commandEvidence(turn.commands,trace.detailSha256?turn.details?.commands:undefined);
            receipt=fingerprint({trace,commands:turn.commands,status:turn.status,actual:turn.actual});
            return trace;
          },
        });
        if (receipt!==fingerprint({trace:execution.trace,commands:execution.commands,status:execution.status,actual:execution.actual}) ||
            execution.status==='completed' && execution.trace.environmentSha256!==plan.environment?.fingerprint ||
            execution.artifacts.length!==paths.length || paths.some((name,i)=>captured.get(name)!==fingerprint(execution.artifacts[i])))
          throw replan();
        const actual=execution.actual;
        const reference=baseline?undefined:plan.baseline?referencedBaseline(transaction,plan):
          latestCompleted(commit(current=>current),'baseline');
        const drift=execution.status==='completed' && (!actual || actual.agent!==plan.agent || actual.model!==plan.model ||
          !!plan.effort && actual.effort!==plan.effort || plan.speed==='fast' && actual.serviceTier!=='priority' ||
          !!reference && !comparableProfiles(reference.actual,actual));
        const unconfirmed=!baseline && execution.status==='completed' && candidate.additionalFiles?.some(file=>
          file.session && file.before!==file.after && !execution.trace.harness?.companions?.some(item=>
            item.path===file.path && item.status==='observed' && file.after!==null && item.sha256===digest(file.after)));
        const status:EvaluationTrial['status']=cancellation.aborted?'cancelled':
          budget.aborted||execution.reason==='EVALUATION_TIMEOUT'?'timed_out':
          execution.status==='aborted'?'interrupted':drift || unconfirmed?'failed':execution.status;
        const artifacts=status==='completed'?execution.artifacts:execution.artifacts.map(item=>({...item,partial:true}));
        const archived = commit(current => {
          const trial = current.trials.find(item => item.trialId === trialId)!;
          trial.actual=actual;
          trial.usage = execution.usage ?? missing;
          trial.status = status;
          trial.finishedAt = now();
          trial.reason = status === 'timed_out' ? 'EVALUATION_TIMEOUT' : status === 'cancelled' ? 'CANCELLED' : drift?'MODEL_PROFILE_UNCONFIRMED':unconfirmed?'COMPONENT_UNCONFIRMED':execution.reason;
          trial.threadId = execution.threadId;
          trial.turnId = execution.turnId;
          trial.trace = execution.trace;
          trial.artifacts = artifacts;
          trial.criteria = judgeTrial(ports.scorer,plan.criteria,{
            status:status==='completed'?'completed':'failed',commands,traceComplete:execution.trace.complete,
          },artifacts);
          if (status === 'completed') current.pendingSpecIds = current.pendingSpecIds.filter(id => id !== specId);
          return trial;
        });
        if (status === 'completed') await reviewTrial(archived);
        if (status !== 'completed') {
          state = status === 'timed_out' ? 'failed' : status;
          reason = status === 'timed_out' ? 'EVALUATION_TIMEOUT' : status === 'cancelled' ? 'CANCELLED' : drift?'MODEL_PROFILE_UNCONFIRMED':unconfirmed?'COMPONENT_UNCONFIRMED':execution.reason;
          recoverable = !['ENVIRONMENT_UNAVAILABLE','CHANGE_CONFLICT','ISOLATION_UNCONFIRMED','EVALUATION_EXECUTION_FAILED','MODEL_PROFILE_UNSUPPORTED','MODEL_PROFILE_UNCONFIRMED'].includes(reason??'');
          break;
        }
      }
      if (!plan.probeOnly && state === 'completed' && plan.blind && plan.mode === 'compare' && !executionSignal.aborted) {
        const current = commit(value => value);
        const base = plan.baseline ? referencedBaseline(transaction, plan) : latestCompleted(current, 'baseline');
        const after = latestCompleted(current, 'candidate');
        if (base && after && (!current.blind || current.blind.gap === 'CANCELLED')) {
          if (!context) throw replan();
          try {
            current.blind=failedGate(plan,after)?{gap:'DETERMINISTIC_CHECK_FAILED',results:[]}:
              await reviewPair(transaction,ports.scorer,context,reviewMaterials(transaction.files,original,after,base),current,base,after);
          } finally {
            commit(value=>{value.attempts=current.attempts;value.blind=current.blind;});
          }
        }
      }
      if (executionSignal.aborted && state === 'completed') {
        state = cancellation.aborted ? 'cancelled' : 'failed';
        reason = cancellation.aborted ? 'CANCELLED' : 'EVALUATION_TIMEOUT';
        recoverable = true;
      }
    } catch (error) {
      if (executionSignal.aborted) {
        state = cancellation.aborted ? 'cancelled' : 'failed';
        reason = cancellation.aborted ? 'CANCELLED' : 'EVALUATION_TIMEOUT';
        recoverable = true;
      } else if (error instanceof InputPending) {
        commit(current=>{current.sessions--;});
        state = 'awaiting_review';
        reason = 'AWAITING_REVIEW';
        recoverable = true;
      } else if (error instanceof CoreError && error.code === 'WORKSPACE_BUSY') {
        state = 'failed';
        reason = error.code;
        recoverable = true;
      } else {
        state = 'failed';
        reason = error instanceof CoreError ? error.code : 'EVALUATION_EXECUTION_FAILED';
      }
    }
    const finished=commit(current => {
      const unfinished = current.trials.at(-1);
      if (unfinished?.status === 'running') {
        unfinished.status = 'failed';
        unfinished.finishedAt = now();
        unfinished.reason = reason;
        unfinished.criteria = interruptedChecks(plan);
        clearTrial(transaction.files, unfinished.trialId);
      }
      current.usage=taskRowUsage([current]);
      if (cancellation.aborted && control.reason()!=='CANCELLED') {
        reason=control.reason();
        recoverable=reason!=='STOPPED';
        state=recoverable?'interrupted':'stopped';
      }
      if (state!=='completed' && state!=='stopped' && (budget.aborted || elapsed(lease)>=lease.timeoutMs)) {
        state='failed';
        reason='EVALUATION_TIMEOUT';
        recoverable=false;
      }
      if (reason==='EVALUATION_TIMEOUT' && (current.sessions>=plan.maxSessions ||
          current.trials.length+current.pendingSpecIds.length>plan.maxAttempts ||
          elapsed(lease)+1000>lease.timeoutMs)) recoverable=false;
      current.status = state;
      current.reason = reason;
      current.recoverable = state === 'completed' ? undefined : recoverable;
      current.elapsedMs=elapsed(lease);
      delete current.lease;
      if (state === 'completed') {
        try { addVerdicts(transaction, plan, current); }
        catch (error) {
          if (!(error instanceof CoreError)) throw error;
          current.status = 'failed';
          current.reason = error.code;
          current.recoverable = false;
        }
      }
      return current;
    });
    return result(plan,finished);
  } finally {control.close();beat.close();transaction.leases.release(lease);}
}

export function evaluationState(transaction:EvaluationStorage,
  request:Extract<EvaluationRequest,{action:'evaluation_status'|'evaluation_cancel'|'evaluation_pause'|'evaluation_stop'}>) {
  return updateEvaluation(transaction, request.evaluationId, record => {
    reconcile(transaction, record);
    const run=select(record,request.runId);
    if (request.action!=='evaluation_status') {
      if (record.plan.parentRun) throw conflict('Control the parent operation.');
      if (request.action==='evaluation_stop' && run?.segmentId===request.segmentId && run.status==='stopped')
        return result(record.plan,run);
      if (request.action==='evaluation_stop' && run?.recoverable && run.segmentId===request.segmentId) {
        run.status='stopped';
        run.reason='STOPPED';
        run.recoverable=false;
        saveEvaluation(transaction, record);
      } else requestControl(record.plan.project,transaction,request.action,request.segmentId,
        run?.status==='running'?run.segmentId:undefined);
    }
    return result(record.plan,run);
  });
}

export function evaluationAction(transaction: EvaluationStorage, request: EvaluationRequest, ports: EvaluationPorts, signal?: AbortSignal) {
  if (request.action === 'evaluation_plan') return createPlan(transaction, request, ports, signal);
  if (request.action === 'evaluation_status' || 'segmentId' in request) {
    return evaluationState(transaction,request);
  }
  return start(transaction, request, ports, signal);
}

export function requireVerifiedChange(transaction: EvaluationStorage, reference: TrialReference,
  change: { changeId: string; project: string; revision: string; activationVersion?: number; baseline?: TrialReference }): EvaluationPlan {
  const record = readEvaluation(transaction, reference.evaluationId);
  const { plan } = record;
  const run = select(record, reference.runId);
  const original = run && latestCompleted(run, 'candidate');
  const trial = original && run && run.status==='completed' && original.trialId===reference.trialId && artifactsIntact(transaction.files, original)
    ? assessedTrial(transaction, plan,run,original,reference) : undefined;
  const base=run?.baseline && (plan.baseline?referencedBaseline(transaction, plan):latestCompleted(run,'baseline'));
  const comparisons=trial && base && run?.baseline ? compare(plan.criteria,
    {ref:run.baseline,trial:base},{ref:reference,trial}):[];
  const required=comparisons.filter(item=>item.mandatory!==false);
  // A user-requested comparison may verify the selected revision after delivery.
  // Bind it to the original task and constraints, never to a probe assessment.
  if (change.baseline && !plan.baseline) {
    const source=readEvaluation(transaction,change.baseline.evaluationId).plan;
    if (plan.mode!=='compare' || !source.probeOnly || plan.parentRun?.kind==='exploration' ||
        source.snapshotSha256!==plan.snapshotSha256 || source.promptSha256!==plan.promptSha256 ||
        source.target!==plan.target || source.project!==plan.project || source.agent!==plan.agent ||
        source.interactionSha256!==plan.interactionSha256 || source.model!==plan.model || source.effort!==plan.effort || source.speed!==plan.speed ||
        source.agentVersion!==plan.agentVersion || source.isolation!==plan.isolation ||
        !plan.environment || source.environment?.fingerprint!==plan.environment.fingerprint ||
        source.effectiveScope!==plan.effectiveScope || source.trialTimeoutMs!==plan.trialTimeoutMs ||
        fingerprint([source.requires,source.criteria,source.source,source.userFiles,source.blind,source.reviewerAgent,source.reviewerModel,source.reviewerEffort,source.reviewerSpeed])!==
          fingerprint([plan.requires,plan.criteria,plan.source,plan.userFiles,plan.blind,plan.reviewerAgent,plan.reviewerModel,plan.reviewerEffort,plan.reviewerSpeed]) ||
        !referencedBaseline(transaction,{...source,baseline:change.baseline}))
      throw new CoreError('CHANGE_UNVERIFIED','Use a comparison of the same task and execution conditions.');
  }
  if (plan.probeOnly || plan.changeId !== change.changeId || plan.project !== change.project || plan.revision !== change.revision ||
      (change.activationVersion !== undefined && plan.activationVersion !== change.activationVersion) ||
      (change.baseline && plan.baseline && !sameAssessment(plan.baseline,change.baseline)) ||
      run?.status !== 'completed' || trial?.trialId !== reference.trialId ||
      !plan.criteria.every(item => item.mandatory===false || trial.criteria.find(criterion => criterion.criterionId === item.id)?.status === 'pass') ||
      !artifactsIntact(transaction.files, trial) || required.some(item => item.outcome === 'regressed' ||
        item.outcome === 'criterion_failed' || item.outcome === 'unconfirmed')) {
    throw new CoreError('CHANGE_UNVERIFIED', 'The supplied trial does not verify this candidate revision.');
  }
  if (plan.mode === 'compare') {
    if (!base || !artifactsIntact(transaction.files, base) || comparisons.length !== plan.criteria.length || !run.baseline) throw replan();
    if (!plan.baseline) assessedTrial(transaction, plan,run,base,run.baseline);
  }
  verifyRecordedFiles(transaction.files,plan,record.request.userFiles);
  if (plan.source) {
    const { bytes } = transaction.files.readRegularBytes(path.join(plan.project, safeFile(plan.source.path)), 1024 * 1024);
    if (digest(bytes) !== plan.source.sha256) throw replan();
  }
  if (plan.fixture) {
    const inputs=collectInputs(transaction.files, {project:plan.project,target:plan.target,baseline:null,candidate:'',dependencies:[],activationVersion:1},
      plan.inputs.map(input=>input.path),{...plan.fixture,inputs:plan.inputs});
    if (inputs.length!==plan.inputs.length) throw replan();
    return plan;
  }
  for (const input of plan.inputs) {
    try {
      const { bytes, mode } = transaction.files.readRegularBytes(path.join(plan.project, snapshotPath(input.path)), 1024 * 1024);
      if (input.sha256 === digest(bytes) && input.executable === ((mode & 0o111) !== 0)) continue;
    } catch (error) { if (!isMissing(error) && !(error instanceof CoreError)) throw error; }
    throw replan();
  }
  return plan;
}

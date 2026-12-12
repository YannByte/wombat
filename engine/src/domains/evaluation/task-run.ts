import { sumUsage, reviewUsage, missing } from '../../infra/trial-usage.js';
import { mountOverlay, verifiedOverlay } from './overlay.js';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import type { EvaluationPlan, EvaluationTrial } from '@wombat/protocol';
import type { TaskExecution } from '../../hosts/ports.js';
import { digest, isMissing, readRegularBytes } from '../../infra/workspace-files.js';
import { blindReview, grade } from './review.js';
import { compare, judge } from './judgement.js';
import { artifactsIntact, clearTrial, findArtifacts, mountTrial, safeFile } from './task-files.js';
import { createPlan, referencedBaseline, verifyHost, verifyWorkspace, type EvaluationPorts } from './task-plan.js';
import { alive, conflict, invalid, readEvaluation, replan, result, saveEvaluation, updateEvaluation, type EvaluationRecord,
  type EvaluationRequest, type RunRecord, type RuntimeRequest, type TrialReference } from './records.js';

const now = () => new Date().toISOString();
const noExecution: TaskExecution = { status: 'interrupted', traceComplete: false, commands: [] };
const failedLease = () => conflict('The active evaluation worker changed.');

function reconcile(record: EvaluationRecord): void {
  const run = record.runs.at(-1);
  const lease = run?.lease;
  if (!run || !lease || (Date.now() <= lease.expires && alive(lease.pid))) return;
  const trial = run.trials.at(-1);
  if (trial?.status === 'running') {
    trial.status = 'interrupted';
    trial.finishedAt = now();
    trial.reason = 'EVALUATION_WORKER_LOST';
    trial.artifacts = findArtifacts(record.plan, trial.trialId, true);
    trial.criteria = judge(record.plan.criteria, noExecution, trial.artifacts);
  }
  run.elapsedMs = lease.previousElapsed + Math.max(0, Math.min(Date.now(), lease.expires) - lease.start);
  run.status = 'interrupted';
  run.recoverable = true;
  run.reason = 'EVALUATION_WORKER_LOST';
  delete run.lease;
  saveEvaluation(record);
  if (trial) clearTrial(trial.trialId);
}

function select(record: EvaluationRecord, runId?: string): RunRecord | undefined {
  if (!runId) return record.runs.at(-1);
  const run = record.runs.find(item => item.runId === runId);
  if (!run) throw missingRun();
  return run;
}

function missingRun() {
  return new CoreError('EVALUATION_NOT_FOUND', 'The selected run does not belong to this plan.');
}

function signature(request: RuntimeRequest): string {
  return digest(JSON.stringify([request.action, request.action === 'evaluation_resume' ? request.runId : null]));
}

export function recordedRun(request: RuntimeRequest) {
  const record=readEvaluation(request.evaluationId);
  return record.requests.find(item=>item.id===request.requestId && item.signature===signature(request))?.runId;
}

function existingRequest(record: EvaluationRecord, request: RuntimeRequest): RunRecord | undefined {
  const recorded = record.requests.find(item => item.id === request.requestId);
  if (recorded) {
    if (recorded.signature !== signature(request)) throw conflict('That evaluation request ID was used with different inputs.');
    return select(record, recorded.runId);
  }
  const latest = record.runs.at(-1);
  if (request.action === 'evaluation_run') return latest;
  if (!latest) throw conflict('Start an evaluation before requesting a recovery or rerun.');
  if (latest.status === 'running') throw conflict('The evaluation already has an active run.');
  if (request.action === 'evaluation_resume') {
    const target = select(record, request.runId);
    if (target !== latest || !latest.recoverable || !['failed', 'cancelled', 'interrupted'].includes(latest.status)) {
      throw conflict('The selected run is not recoverable.');
    }
  }
  return undefined;
}

function recordRequest(record: EvaluationRecord, request: RuntimeRequest, run: RunRecord): void {
  if (record.requests.some(item => item.id === request.requestId)) return;
  if (record.requests.length >= 64) throw new CoreError('RESOURCE_LIMIT', 'The plan has reached its request history limit.');
  record.requests.push({ id: request.requestId, signature: signature(request), runId: run.runId });
  saveEvaluation(record);
}

function latestCompleted(run: RunRecord, specId: string): EvaluationTrial | undefined {
  const previous = run.trials.filter(item => item.specId === specId).at(-1);
  return previous?.status === 'completed' ? previous : undefined;
}

function newRun(record: EvaluationRecord): RunRecord {
  if (record.runs.length >= 8) throw new CoreError('RESOURCE_LIMIT', 'The plan has reached its run history limit.');
  return { runId: randomUUID(), status: 'running', startedAt: now(), elapsedMs: 0, trials: [],
    reusedTrialIds: [], pendingSpecIds: record.plan.specs.map(spec => spec.specId), comparisons: [] };
}

function claim(record: EvaluationRecord, request: RuntimeRequest) {
  reconcile(record);
  const existing = existingRequest(record, request);
  if (existing) {
    recordRequest(record, request, existing);
    return { response: result(record.plan, existing) };
  }
  const resumed = request.action === 'evaluation_resume';
  const run = resumed ? select(record, request.runId)! : newRun(record);
  const external = referencedBaseline(record.plan);
  const reusedTrialIds: string[] = external ? [external.trialId] : [];
  const pendingSpecIds = record.plan.specs.filter(spec => {
    const previous = latestCompleted(run, spec.specId);
    if (!previous) return true;
    if (!artifactsIntact(previous.trialId, previous.artifacts)) {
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
  const start = Date.now();
  const lease = { id: randomUUID(), pid: process.pid, start, previousElapsed: run.elapsedMs,
    expires: start + record.plan.runTimeoutMs - run.elapsedMs + 5000 };
  Object.assign(run, { status: 'running', lease, reusedTrialIds, pendingSpecIds,
    comparisons: [], reason: undefined, recoverable: undefined, candidate: undefined });
  if (!resumed) record.runs.push(run);
  recordRequest(record, request, run);
  return { run, lease, pendingSpecIds };
}

function editOwned<T>(plan: EvaluationPlan, runId: string, leaseId: string, edit: (run: RunRecord, record: EvaluationRecord) => T): T {
  return updateEvaluation(plan.evaluationId, record => {
    const run = select(record, runId)!;
    if (run.lease?.id !== leaseId || Date.now() > run.lease.expires) throw failedLease();
    const modified = edit(run, record);
    saveEvaluation(record);
    return modified;
  });
}

function addVerdicts(plan: EvaluationPlan, run: RunRecord) {
  const candidate = latestCompleted(run, 'candidate');
  const ref = (trial: EvaluationTrial) => ({ evaluationId: plan.evaluationId, runId: run.runId, trialId: trial.trialId });
  const base = plan.baseline ? referencedBaseline(plan) : latestCompleted(run, 'baseline');
  if ((base && !artifactsIntact(base.trialId, base.artifacts)) || (candidate && !artifactsIntact(candidate.trialId, candidate.artifacts))) {
    throw conflict('Trial artifacts changed before comparison.');
  }
  if (base) run.baseline = plan.baseline ?? ref(base);
  if (!candidate) return;
  run.candidate = ref(candidate);
  if (base) run.comparisons = compare(plan.criteria, { ref: plan.baseline ?? ref(base), trial: base }, { ref: ref(candidate), trial: candidate });
}

async function start(request: RuntimeRequest, ports: EvaluationPorts, outer?: AbortSignal) {
  if (!request.requestId.trim() || /[\x00-\x1f\x7f]/.test(request.requestId)) throw invalid('Supply a nonempty evaluation request ID.');
  const queued = updateEvaluation(request.evaluationId, record => {
    reconcile(record);
    const existing = existingRequest(record, request);
    if (!existing) return { record };
    recordRequest(record, request, existing);
    return { response: result(record.plan, existing) };
  });
  if (queued.response) return queued.response;
  const original = queued.record!;
  const plan = original.plan;
  const { host, binding } = await verifyHost(plan, ports, outer);
  const { candidate, inputs, mounted } = verifyWorkspace(original, ports);
  if (outer?.aborted) throw new CoreError('CANCELLED', 'Evaluation was cancelled before execution.');
  const claimed = updateEvaluation(plan.evaluationId, record => claim(record, request));
  if (claimed.response) return claimed.response;
  const { run, lease, pendingSpecIds } = claimed;
  if (!run || !lease || !pendingSpecIds) throw failedLease();
  const commit = <T>(edit: (current: RunRecord) => T) => editOwned(plan, run.runId, lease.id, edit);
  const budget = AbortSignal.timeout(Math.max(1, Math.min(plan.runTimeoutMs, plan.exploration?.timeoutMs ?? Infinity) - lease.previousElapsed));
  const executionSignal = outer ? AbortSignal.any([outer, budget]) : budget;
  let state: RunRecord['status'] = 'completed';
  let reason: string | undefined;
  let recoverable = false;
  let started = false;
  let sessions = run.trials.reduce((total, item) => total + 1 + (item.attempts?.length ?? 0), 0);
  const reserveSession = () => {
    if (sessions >= (plan.exploration?.maxSessions ?? Infinity)) throw new CoreError('SESSION_LIMIT', 'The session budget is exhausted.');
    ports.reserveSession?.();
    sessions++;
  };
  const context = { host, binding, model: plan.reviewerModel ?? plan.model, timeoutMs: plan.trialTimeoutMs, signal: executionSignal, reserveSession };

  const reviewTrial = async (archived: EvaluationTrial) => {
    if (!plan.criteria.some(item => item.kind === 'content')) return;
    await grade(context, original, archived);
    commit(current => {
      const trial = current.trials.find(item => item.trialId === archived.trialId)!;
      trial.criteria = archived.criteria;
      trial.attempts = archived.attempts;
    });
  };
  try {
    for (const trial of run.trials) {
      if (run.reusedTrialIds.includes(trial.trialId) && (!trial.attempts?.length || trial.attempts.at(-1)?.reason === 'CANCELLED')) {
        await reviewTrial(trial);
      }
    }
    for (const specId of pendingSpecIds) {
      if (executionSignal.aborted) break;
      const spec = plan.specs.find(item => item.specId === specId)!;
      // Recheck frozen inputs before each session, using the previously captured bytes for the copy.
      verifyWorkspace(original, ports);
      if (started) await verifyHost(plan, ports, executionSignal);
      started = true;
      reserveSession();
      const trialId = randomUUID();
      commit(current => {
        const previous = current.trials.filter(item => item.specId === specId).at(-1);
        current.trials.push({ trialId, specId, ...(previous ? { previousTrialId: previous.trialId } : {}),
          status: 'running', startedAt: now(), artifacts: [], criteria: [] });
      });
      let execution: TaskExecution;
      const timer = AbortSignal.timeout(plan.trialTimeoutMs);
      try {
        const side = mountTrial(trialId, inputs, plan.target, spec.variant === 'baseline' ? candidate.baseline : candidate.candidate);
        host.prepare(side.home);
        mountOverlay(side.home,mounted);
        execution = await host.execute(side.home, side.workspace, plan.model, binding, original.request.prompt,
          AbortSignal.any([executionSignal, timer]));
      } catch (error) {
        execution = { ...noExecution, status: 'failed', reason: error instanceof CoreError ? error.code : 'EVALUATION_EXECUTION_FAILED' };
      }
      const status: EvaluationTrial['status'] = outer?.aborted ? 'cancelled' :
        (budget.aborted || timer.aborted) ? 'timed_out' : execution.status === 'aborted' ? 'interrupted' : execution.status;
      const artifacts = findArtifacts(plan, trialId, status !== 'completed');
      const archived = commit(current => {
        const trial = current.trials.find(item => item.trialId === trialId)!;
        trial.usage = execution.usage ?? missing;
        trial.status = status;
        trial.finishedAt = now();
        trial.reason = status === 'timed_out' ? 'EVALUATION_TIMEOUT' : status === 'cancelled' ? 'CANCELLED' : execution.reason;
        trial.threadId = execution.threadId;
        trial.turnId = execution.turnId;
        trial.artifacts = artifacts;
        trial.criteria = judge(plan.criteria, execution, artifacts);
        if (status === 'completed') current.pendingSpecIds = current.pendingSpecIds.filter(id => id !== specId);
        return trial;
      });
      clearTrial(trialId);
      if (status === 'completed') await reviewTrial(archived);
      if (status !== 'completed') {
        state = status === 'timed_out' ? 'failed' : status;
        reason = status === 'timed_out' ? 'EVALUATION_TIMEOUT' : status === 'cancelled' ? 'CANCELLED' : execution.reason;
        recoverable = reason !== 'ISOLATION_UNCONFIRMED' && reason !== 'EVALUATION_EXECUTION_FAILED';
        break;
      }
    }
    if (state === 'completed' && plan.blind && plan.mode === 'compare' && !executionSignal.aborted) {
      const current = commit(value => value);
      const base = plan.baseline ? referencedBaseline(plan) : latestCompleted(current, 'baseline');
      const after = latestCompleted(current, 'candidate');
      if (base && after && (!current.blind || current.blind.gap === 'CANCELLED')) {
        const blind = await blindReview(context, original, current, base, after);
        commit(value => { value.attempts = current.attempts; value.blind = blind; });
      }
    }
    if (executionSignal.aborted && state === 'completed') {
      state = outer?.aborted ? 'cancelled' : 'failed';
      reason = outer?.aborted ? 'CANCELLED' : 'EVALUATION_TIMEOUT';
      recoverable = true;
    }
  } catch (error) {
    if (executionSignal.aborted) {
      state = outer?.aborted ? 'cancelled' : 'failed';
      reason = outer?.aborted ? 'CANCELLED' : 'EVALUATION_TIMEOUT';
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
  return commit(current => {
    const unfinished = current.trials.at(-1);
    if (unfinished?.status === 'running') {
      unfinished.status = 'failed';
      unfinished.finishedAt = now();
      unfinished.reason = reason;
      unfinished.criteria = judge(plan.criteria, noExecution, []);
      clearTrial(unfinished.trialId);
    }
    current.usage = {execution:sumUsage(current.trials.map(t=>t.usage)),
      baseline:sumUsage(current.trials.filter(t=>t.specId==='baseline').map(t=>t.usage)),
      candidate:sumUsage(current.trials.filter(t=>t.specId==='candidate').map(t=>t.usage)),
      overhead:reviewUsage([...current.trials.flatMap(t=>t.attempts ?? []),...current.attempts ?? []].map(a=>a.usage))};
    current.status = state;
    current.reason = reason;
    current.recoverable = state === 'completed' ? undefined : recoverable;
    current.elapsedMs = lease.previousElapsed + Math.max(0, Date.now() - lease.start);
    delete current.lease;
    if (state === 'completed') {
      try { addVerdicts(plan, current); }
      catch (error) {
        if (!(error instanceof CoreError)) throw error;
        current.status = 'failed';
        current.reason = error.code;
        current.recoverable = false;
      }
    }
    return result(plan, current);
  });
}

export function evaluationAction(request: EvaluationRequest, ports: EvaluationPorts, signal?: AbortSignal) {
  if (request.action === 'evaluation_plan') return createPlan(request, ports, signal);
  if (request.action === 'evaluation_status') {
    return updateEvaluation(request.evaluationId, record => {
      reconcile(record);
      return result(record.plan, select(record, request.runId));
    });
  }
  return start(request, ports, signal);
}

export function requireVerifiedChange(reference: TrialReference,
  change: { changeId: string; project: string; revision: string; activationVersion?: number; baseline?: TrialReference }): EvaluationPlan {
  const record = readEvaluation(reference.evaluationId);
  const { plan } = record;
  const run = select(record, reference.runId);
  const trial = run && latestCompleted(run, 'candidate');
  if (plan.changeId !== change.changeId || plan.project !== change.project || plan.revision !== change.revision ||
      (change.activationVersion !== undefined && plan.activationVersion !== change.activationVersion) ||
      (change.baseline && (plan.baseline?.evaluationId !== change.baseline.evaluationId || plan.baseline.runId !== change.baseline.runId ||
        plan.baseline.trialId !== change.baseline.trialId || !run?.comparisons.some(item => item.outcome === 'improved'))) ||
      run?.status !== 'completed' || trial?.trialId !== reference.trialId ||
      !plan.criteria.every(item => trial.criteria.find(criterion => criterion.criterionId === item.id)?.status === 'pass') ||
      !artifactsIntact(trial.trialId, trial.artifacts) || run.comparisons.some(item => item.outcome === 'regressed' ||
        item.outcome === 'criterion_failed' || item.outcome === 'unconfirmed')) {
    throw new CoreError('CHANGE_UNVERIFIED', 'The supplied trial does not verify this candidate revision.');
  }
  if (plan.mode === 'compare') {
    const base = plan.baseline ? referencedBaseline(plan) : latestCompleted(run, 'baseline');
    if (!base || !artifactsIntact(base.trialId, base.artifacts) || run.comparisons.length !== plan.criteria.length) throw replan();
  }
  verifiedOverlay(plan.effectiveScope,plan.userFiles,record.request.userFiles);
  if (plan.source) {
    const { bytes } = readRegularBytes(path.join(plan.project, safeFile(plan.source.path)), 1024 * 1024);
    if (digest(bytes) !== plan.source.sha256) throw replan();
  }
  for (const input of plan.inputs) {
    try {
      const { bytes, mode } = readRegularBytes(path.join(plan.project, safeFile(input.path)), 1024 * 1024);
      if (input.sha256 === digest(bytes) && input.executable === ((mode & 0o111) !== 0)) continue;
    } catch (error) { if (!isMissing(error) && !(error instanceof CoreError)) throw error; }
    throw replan();
  }
  return plan;
}

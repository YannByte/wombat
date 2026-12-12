import { lstatSync } from 'node:fs';
import path from 'node:path';
import { CoreError, validateAgentRequest, validateHarnessResult } from '@wombat/protocol';
import type { AgentRequest, EvaluationPlan, EvaluationResult, EvaluationRun } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import { atomicWrite, dataRoot, digest, readRegular, withWorkspaceLock } from '../../infra/workspace-files.js';

type Action = AgentRequest['params'];
export type PlanRequest = Extract<Action, { action: 'evaluation_plan' }>;
export type RuntimeRequest = Extract<Action, { action: 'evaluation_run' | 'evaluation_resume' | 'evaluation_rerun' }>;
export type EvaluationRequest = PlanRequest | RuntimeRequest | Extract<Action, { action: 'evaluation_status' }>;
export type TrialReference = NonNullable<EvaluationPlan['baseline']>;
export type Criterion = EvaluationPlan['criteria'][number];
export type CandidateSnapshot = {
  project: string; target: string; activationVersion: number; baseline: string | null; candidate: string;
  dependencies: { path: string; sha256: string | null }[];
};

export type Lease = { id: string; pid: number; start: number; expires: number; previousElapsed: number };
export type RunRecord = EvaluationRun & { lease?: Lease };
export type EvaluationRecord = {
  version: 1;
  plan: EvaluationPlan;
  request: PlanRequest;
  runs: RunRecord[];
  requests: { id: string; signature: string; runId: string }[];
};
export const evaluationArea = 'evaluations-v1';
export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);
export const conflict = (message: string) => new CoreError('CHANGE_CONFLICT', message);
export const replan = () => conflict('Frozen workspace, candidate or host conditions changed. Create a new evaluation plan.');

export function validLease(lease: unknown): lease is Lease {
  return object(lease) && typeof lease.id === 'string' && uuid.test(lease.id) &&
    ['pid','start','expires','previousElapsed'].every(key => typeof lease[key] === 'number' && Number.isSafeInteger(lease[key])) &&
    Number(lease.pid) >= 1 && Number(lease.pid) <= 2147483647 && Number(lease.previousElapsed) >= 0;
}

export function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return !(error instanceof Error && 'code' in error && error.code === 'ESRCH'); }
}

function fileOf(id: string, create = false): string {
  if (!uuid.test(id)) throw invalid('Invalid evaluation identifier.');
  return path.join(dataRoot(evaluationArea, create), id + '.json');
}

export function result(plan: EvaluationPlan, record?: RunRecord): EvaluationResult {
  if (!record) return { kind: 'evaluation', outputVersion: 1, plan };
  const { lease, ...run } = record;
  return { kind: 'evaluation', outputVersion: 1, plan, run };
}

const badRecord = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged evaluation record.');

export function readEvaluation(id: string): EvaluationRecord {
  const file = fileOf(id);
  if (!lstatSync(file, { throwIfNoEntry: false })) throw new CoreError('EVALUATION_NOT_FOUND', 'Evaluation plan was not found.');
  let envelope: unknown;
  try { envelope = JSON.parse(readRegular(file, 2 * 1024 * 1024).text); }
  catch { throw badRecord(); }
  if (!object(envelope) || !object(envelope.record) || envelope.record.version !== 1 ||
      digest(JSON.stringify(envelope.record)) !== envelope.sha256) throw badRecord();
  const { plan, request, runs, requests } = envelope.record;
  if (!object(plan) || plan.evaluationId !== id || !validateHarnessResult({ kind: 'evaluation', outputVersion: 1, plan }) ||
      !object(request) || request.action !== 'evaluation_plan' || !validateAgentRequest({ method: 'harness', params: request }) ||
      (request.mode === 'baseline' ? plan.mode !== 'baseline' || request.target !== plan.target :
        request.changeId !== plan.changeId || request.revision !== plan.revision) ||
      typeof request.prompt !== 'string' || digest(request.prompt) !== plan.promptSha256 ||
      !Array.isArray(runs) || runs.length > 8 || !Array.isArray(requests) || requests.length > 64) throw badRecord();
  for (const run of runs) {
    if (!object(run) || typeof run.runId !== 'string' || !uuid.test(run.runId)) throw badRecord();
    const { lease, ...publicRun } = run;
    if (!validateHarnessResult({ kind: 'evaluation', outputVersion: 1, plan, run: publicRun }) ||
        (run.status === 'running') !== (lease !== undefined) ||
        (lease !== undefined && !validLease(lease)) ||
        !Array.isArray(run.trials) || run.trials.some(trial => !object(trial) || typeof trial.trialId !== 'string' ||
          !uuid.test(trial.trialId) || !Array.isArray(plan.specs) || !plan.specs.some(spec => object(spec) && spec.specId === trial.specId))) throw badRecord();
  }
  if (requests.some(item => !object(item) || typeof item.id !== 'string' || typeof item.signature !== 'string' ||
      !runs.some(run => run.runId === item.runId))) throw badRecord();
  return envelope.record as EvaluationRecord;
}

export function saveEvaluation(record: EvaluationRecord): void {
  const sha256 = digest(JSON.stringify(record));
  const text = JSON.stringify({ sha256, record });
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw new CoreError('RESOURCE_LIMIT', 'The evaluation record exceeds its storage limit.');
  atomicWrite(fileOf(record.plan.evaluationId, true), text, 0o600);
}

export function updateEvaluation<T>(id: string, update: (record: EvaluationRecord) => T): T {
  if (!uuid.test(id)) throw invalid('Invalid evaluation identifier.');
  return withWorkspaceLock(fileOf(id), () => update(readEvaluation(id)), true);
}

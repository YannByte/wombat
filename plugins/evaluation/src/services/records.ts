import { isEvaluationPlan, isPlanRequest, isEvaluationRun } from '../generated/validate-records.js';
import {stampEvaluation} from './run-state.js';
import type {EvaluationStorage} from '../storage.js';
import {lookup,remember} from '@wombat/workspace';
import {digest, fingerprint, scopedId, type Lease, type RecordOperation as Operation, validLease} from '@wombat/runtime';
import {
  CoreError, type Command, type EvaluationPlan, type EvaluationResult, type EvaluationRun,
} from '../contracts.js';
import { object } from '@wombat/workspace';
export type {CandidateSnapshot} from '@wombat/workspace';

type Action = Command;
export type PlanRequest = Extract<Action, { action: 'evaluation_plan' }>;
export type RuntimeRequest = Extract<Action, { action: 'evaluation_run' | 'evaluation_resume' | 'evaluation_rerun' }>;
export type EvaluationRequest = PlanRequest | RuntimeRequest | Extract<Action, { action: 'evaluation_status'|'evaluation_cancel'|'evaluation_pause'|'evaluation_stop' }>;
export type TrialReference = NonNullable<EvaluationPlan['baseline']>;
export type Criterion = EvaluationPlan['criteria'][number];
export type RunRecord = EvaluationRun & { lease?: Lease };
export type EvaluationRecord = {
  storageVersion?:number;
  version: 1;
  plan: EvaluationPlan;
  request: PlanRequest;
  runs: RunRecord[];
  requests: { id: string; signature: string; runId: string }[];
};

export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const invalid = (message: string) => new CoreError('INVALID_ARGUMENT', message);
export const conflict = (message: string) => new CoreError('CHANGE_CONFLICT', message);
export const replan = () => conflict('Frozen workspace, candidate or agent conditions changed. Create a new evaluation plan.');

// Only a unique run can be inferred. Reruns never retarget an evidence reference.
export function selectRun(record:EvaluationRecord,runId?:string) {
  if (runId===undefined) {
    if (record.runs.length>1) throw new CoreError('INVALID_ARGUMENT','Select a run.',
      {field:'run',runs:record.runs.map(run=>run.runId)});
    return record.runs[0];
  }
  const selected=record.runs.find(item=>item.runId===runId);
  if (!selected) throw new CoreError('EVALUATION_NOT_FOUND','The selected run does not belong to this plan.');
  return selected;
}

export function result(plan: EvaluationPlan, record?: RunRecord): EvaluationResult {
  if (!record) return { kind: 'evaluation', outputVersion: 1, plan };
  const { lease, ...run } = record;
  return { kind: 'evaluation', outputVersion: 1, plan, run };
}

const badRecord = () => new CoreError('INVALID_RECORD', 'Unsupported or damaged evaluation record.');

export function readEvaluation(transaction: EvaluationStorage, id: string): EvaluationRecord {
  const ws=transaction.files.locate(id);
  const row=ws && transaction(ws,db=>db.read('evaluation',id));
  if (!row) throw new CoreError('EVALUATION_NOT_FOUND','Evaluation plan was not found.');
  return decodeEvaluation(ws.project,id,row);
}

export function decodeEvaluation(project:string,id:string,row:{value:unknown;version:number}):EvaluationRecord {
  const value=row.value;
  if (!object(value) || value.version!==1) throw badRecord();
  const {plan,request,runs,requests}=value;
  if (!isEvaluationPlan(plan) || (plan.status==='ready' && !plan.environment) || plan.project!==project || plan.evaluationId!==id ||
      !isPlanRequest(request) || JSON.stringify(request.companions)!==JSON.stringify(plan.companions) || JSON.stringify(request.requires)!==JSON.stringify(plan.requires) ||
      request.staticCheck?.checkId!==plan.staticCheck?.reference.checkId ||
      JSON.stringify(request.staticCheck?.rules)!==JSON.stringify(plan.staticCheck?.reference.rules) ||
      (request.mode === 'baseline' ? plan.mode !== 'baseline' || request.target !== plan.target :
        request.changeId !== plan.changeId || request.revision !== plan.revision) ||
      typeof request.prompt !== 'string' || digest(request.prompt) !== plan.promptSha256 ||
      !Array.isArray(runs) || runs.length > 8 || !Array.isArray(requests) || requests.length > 64) throw badRecord();
  if (plan.environment) {
    const {fingerprint:expected,...facts}=plan.environment;
    if (fingerprint(facts)!==expected) throw badRecord();
  }
  for (const run of runs) {
    if (!object(run) || typeof run.runId !== 'string' || !uuid.test(run.runId)) throw badRecord();
    const { lease, ...publicRun } = run;
    if (!isEvaluationRun(publicRun) ||
        publicRun.trials.some(t=>t.status==='completed' && t.trace?.environmentSha256!==plan.environment?.fingerprint) ||
        (run.status === 'running') !== (lease !== undefined) ||
        (lease !== undefined && !validLease(lease)) ||
        !Array.isArray(run.trials) || run.trials.some(trial => !object(trial) || typeof trial.trialId !== 'string' ||
          !scopedId.test(trial.trialId) || trial.trialId.slice(0,12)!==id.slice(0,12) || !Array.isArray(plan.specs) || !plan.specs.some(spec => object(spec) && spec.specId === trial.specId))) throw badRecord();
  }
  if (requests.some(item => !object(item) || typeof item.id !== 'string' || typeof item.signature !== 'string' ||
      !runs.some(run => run.runId === item.runId))) throw badRecord();
  return {...value as EvaluationRecord,storageVersion:row.version};
}

export function storedPlan(transaction: EvaluationStorage, project:string,op:Operation) {
  const ref=transaction(transaction.files.open(project),db=>lookup(db,op));
  if (!ref) return;
  const {plan}=readEvaluation(transaction, ref.id);
  if (plan.project!==project) throw badRecord();
  return plan;
}

export function saveEvaluation(transaction: EvaluationStorage, record: EvaluationRecord,op?:Operation,checkpoint=true): string {
  const latest=record.runs.at(-1);
  if (latest && checkpoint) stampEvaluation(record.plan,latest);
  const {storageVersion=0,...value}=record;
  const ws=transaction.files.open(value.plan.project);
  const id=value.plan.evaluationId;
  if (!scopedId.test(id) || ws.workspaceId.slice(0,12)!==id.slice(0,12)) throw badRecord();
  if (Buffer.byteLength(JSON.stringify(value))>2*1024*1024)
    throw new CoreError('RESOURCE_LIMIT','The evaluation record exceeds its storage limit.');
  return transaction(ws,db=>{
    if (op) {
      const prior=lookup(db,op);
      if (prior) return prior.id;
      remember(db,op,{id});
    }
    record.storageVersion=db.save('evaluation',id,value,storageVersion);
    return id;
  });
}

export function updateEvaluation<T>(transaction: EvaluationStorage, id:string,update:(record:EvaluationRecord)=>T):T {
  if (!scopedId.test(id)) throw invalid('Invalid evaluation identifier.');
  return transaction.files.lock('evaluation:'+id,()=>update(readEvaluation(transaction, id)),true);
}

import type {ImprovementPorts} from './plan-exploration.js';
import type {EvaluateTask} from '@wombat/evaluation';
import {CoreError,type ExplorationBatch,type ExplorationResult} from '@wombat/protocol/contracts';
import type {EvaluationReader} from '../service.js';

export type Entry=ExplorationBatch['attempts'][number];
export type Choice=Extract<Entry,{revision:string}>;
export const revisions=(batch:ExplorationBatch)=>batch.attempts.filter(a=>'revision' in a);
export const originals=(batch:ExplorationBatch):Extract<Entry,{kind:'original'}>[]=>batch.attempts.filter(a=>a.kind==='original');
export const assessed=(choice:Choice)=>choice.probe??choice.verification;
export const parentOf = ({changeId,revision}:Choice) => ({changeId,revision});

// History is read by exact identity, independently of current write or execution eligibility.
export function archivedEdit(read:ImprovementPorts['archivedRevision'],
    scope:{project:string;target:string;companions?:string[]},choice:Pick<Choice,'changeId'|'revision'>) {
  const edit=read(choice.changeId,choice.revision);
  if (edit.project!==scope.project || edit.target!==scope.target || edit.multiple && (!edit.files?.length || edit.files.some(f=>!scope.companions?.includes(f.path))))
    throw new CoreError('CHANGE_CONFLICT','Historical proposal is outside the selected target.');
  return edit;
}

export function archivedContent(...args:Parameters<typeof archivedEdit>) {
  return archivedEdit(...args).after;
}

export interface BatchContext {
  plan:ReturnType<EvaluationReader['readPlan']>;
  task:ReturnType<EvaluationReader['taskInputs']>;
  report:ExplorationResult;
  evaluation:EvaluationReader;
  ports:ImprovementPorts;
  checkpoint():void;
  signal:AbortSignal;
  progress?(message:string):void;
}

export interface ExecutionContext extends BatchContext {
  inspectCandidate?:import('./plan-exploration.js').ImprovementPorts['inspectCandidate'];
  evaluateTask:EvaluateTask;
  cancellation:AbortSignal;
  remaining():number;
  check():void;
  pendingReview():void;
  reserveSession(timeoutMs?:number):void;
}

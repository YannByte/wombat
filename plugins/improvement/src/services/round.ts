import type {ImprovementContext} from './plan-exploration.js';
import type {EvaluateTask} from '@wombat/evaluation';
import {CoreError,type ExplorationRound,type ExplorationResult,type EvaluationRun} from '@wombat/protocol/contracts';
import type {EvaluationReader} from '../service.js';

export type Choice = ExplorationRound['candidates'][number];
export type Tested = {content:string; run:EvaluationRun; choice:Choice};
export const parentOf = ({changeId,revision}:Choice) => ({changeId,revision});

// History is read by exact identity, independently of current write or execution eligibility.
export function archivedContent(read:ImprovementContext['archivedRevision'],
    scope:{project:string;target:string},choice:Pick<Choice,'changeId'|'revision'>) {
  const edit=read(choice.changeId,choice.revision);
  if (edit.project!==scope.project || edit.target!==scope.target || edit.multiple)
    throw new CoreError('CHANGE_CONFLICT','Historical proposal is outside the selected target.');
  return edit.after;
}

export interface RoundContext {
  repetitions:number;
  plan:ReturnType<EvaluationReader['readPlan']>;
  task:ReturnType<EvaluationReader['taskInputs']>;
  report:ExplorationResult;
  evaluation:EvaluationReader;
  ports:ImprovementContext;
  checkpoint():void;
  signal:AbortSignal;
  progress?(message:string):void;
}

export interface ExecutionContext extends RoundContext {
  inspectCandidate?:import('./plan-exploration.js').ImprovementContext['inspectCandidate'];
  validation?:import('./improvement-plan.js').ImprovementPlan['validation'];
  evaluateTask:EvaluateTask;
  cancellation:AbortSignal;
  remaining():number;
  check():void;
  pendingReview():void;
  reserveSession():void;
}

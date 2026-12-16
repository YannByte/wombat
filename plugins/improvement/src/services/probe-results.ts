import {revisions,type Choice,type ExecutionContext} from './batch-context.js';
import {type EvaluationRun,type ExplorationBatch} from '@wombat/protocol/contracts';
import {InputPending} from '@wombat/runtime';
import {eligibility} from '../selection.js';
import {settleBranch} from '../batch.js';

export function probeResults(input:ExecutionContext) {
  const {report,plan,checkpoint,signal,cancellation,pendingReview}=input;
  const recordOutcome=(choice:Choice,run:EvaluationRun)=>{
    const paused=(cancellation.aborted||run.reason==='PAUSED'||run.runState?.reason==='yielded'||run.reason==='STEP_BUDGET_TOO_SMALL')&&!!run.recoverable;
    settleBranch(report,choice,run.sessions,!paused&&run.status!=='awaiting_review');
    if (paused) {checkpoint();return;}
    if (run.status==='awaiting_review') {
      pendingReview();
      checkpoint();
      throw new InputPending();
    }
    choice.verification=run.status==='completed'?run.candidate:undefined;
    if (plan.probeOnly) {
      choice.probe=run.status==='completed'?run.probe?.reference:undefined;
      choice.reason=choice.probe?'PROBED':run.reason??'EXECUTION_INCOMPLETE';
    }
    else {
      choice.reason=eligibility(run);
      if (choice.reason==='improved' && input.validation) choice.reason='PENDING_VALIDATION';
      choice.eligible=choice.reason==='improved';
    }
    checkpoint();
  };
  function completed(round:ExplorationBatch) {
    if (signal.aborted) return [];
    round.completed=true;
    checkpoint();
    return revisions(round).filter(c=>!!c.probe || !!c.verification);
  }
  return {recordOutcome,completed};
}

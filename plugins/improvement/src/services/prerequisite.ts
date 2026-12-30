import {CoreError} from '@wombat/runtime/contracts';
import type {ImprovementPorts} from './plan-exploration.js';
import type {Choice} from './batch-context.js';

// A draft can be inspected even when one of its required files is absent.
// Reject that draft before allocating sessions. A frozen trial must still fail on drift.
export function executionCandidate(read:ImprovementPorts['candidateForEvaluation'],
    choice:Pick<Choice,'changeId'|'revision'|'evaluationId'|'eligible'|'reason'>) {
  try {
    return read(choice.changeId,choice.revision);
  } catch (error) {
    if (choice.evaluationId || !(error instanceof CoreError) || error.code!=='CHANGE_UNVERIFIED') throw error;
    choice.eligible=false;
    choice.reason=error.code;
    return;
  }
}

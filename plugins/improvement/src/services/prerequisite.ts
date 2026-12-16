import type {EvaluationPlan} from '@wombat/protocol/contracts';
import {CoreError} from '@wombat/protocol/shared';
import type {ImprovementPorts} from './plan-exploration.js';
import type {Choice} from './batch-context.js';

// Only Improvement may ask Rules to interpret a proposed revision.
// Never pass the baseline proof or the Rules reader to a child trial.
export function candidateEvidence(plan:EvaluationPlan,choice:Choice,inspect:ImprovementPorts['inspectCandidate']) {
  if (!plan.staticCheck) return {checkProof:undefined};
  if (!inspect) throw new CoreError('CHECK_CONFLICT','Missing Rules service for this revision.');
  try {
    const proof=inspect({changeId:choice.changeId,revision:choice.revision});
    const frozen=plan.staticCheck;
    if (proof.binding.assemblySha256!==frozen.assemblySha256 ||
        JSON.stringify(proof.binding.revisions)!==JSON.stringify(frozen.revisions))
      throw new CoreError('CHECK_CONFLICT','Rule revisions changed.');
    return {checkProof:proof};
  } catch (error) {
    if (!(error instanceof CoreError) || error.code!=='CHECK_CONFLICT') throw error;
    choice.eligible=false;
    choice.reason=error.code;
    return;
  }
}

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

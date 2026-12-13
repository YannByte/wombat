import type {EvaluationPlan} from '@wombat/protocol/contracts';
import {CoreError} from '@wombat/protocol/shared';
import type {ImprovementContext} from './plan-exploration.js';
import type {Choice} from './round.js';

// Only Improvement may ask Inspection to interpret a proposed revision.
// Never pass the baseline proof or the Inspection reader to a child trial.
export function candidateEvidence(plan:EvaluationPlan,choice:Choice,inspect:ImprovementContext['inspectCandidate']) {
  if (!plan.inspection) return {inspectionProof:undefined};
  if (!inspect) throw new CoreError('CHECK_CONFLICT','Missing inspection service for this revision.');
  try {
    const proof=inspect({changeId:choice.changeId,revision:choice.revision});
    const frozen=plan.inspection;
    if (proof.binding.assemblySha256!==frozen.assemblySha256 ||
        JSON.stringify(proof.binding.revisions)!==JSON.stringify(frozen.revisions))
      throw new CoreError('CHECK_CONFLICT','Inspection rules changed.');
    return {inspectionProof:proof};
  } catch (error) {
    if (!(error instanceof CoreError) || error.code!=='CHECK_CONFLICT') throw error;
    choice.eligible=false;
    choice.reason=error.code;
    return;
  }
}

// A draft can be inspected even when one of its required files is absent.
// Reject that draft before allocating sessions. A frozen trial must still fail on drift.
export function executionCandidate(read:ImprovementContext['candidateForEvaluation'],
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

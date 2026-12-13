import {isComparisonRef} from '@wombat/protocol/records';
import {CoreError,type ComparisonRef,type EvaluationRun} from '@wombat/protocol/contracts';
import {reviewPair,verifiedMapping} from './blind-review.js';
import {fingerprint} from '@wombat/runtime';
import {type EvaluationStorage} from '../storage.js';
import {blindOutcome} from '../summary.js';
import {trialEvidence} from './evidence.js';
import {reviewer} from './model-settings.js';
import {readEvaluation,type TrialReference} from './records.js';
import {reviewMaterials} from './review-input.js';
import {baselineKey,verifyReviewer,type EvaluationPorts} from './task-plan.js';

type Pair=Pick<ComparisonRef,'left'|'right'>;
type Review=Pick<EvaluationRun,'attempts'|'blind'>;
const invalid=()=>new CoreError('CHANGE_UNVERIFIED','Cannot verify the paired deliverables under the same frozen conditions.');

function comparable(storage:EvaluationStorage,project:string,{left,right}:Pair) {
  if (left.trialId===right.trialId || [left,right].some(ref=>
      storage.files.locate(ref.evaluationId)?.project!==project)) throw invalid();
  const a=trialEvidence(storage,left), b=trialEvidence(storage,right);
  if (!a.plan.blind || !b.plan.blind || a.plan.revision===b.plan.revision ||
      baselineKey(a.plan)!==baselineKey(b.plan) ||
      fingerprint([a.plan.parentRun,a.plan.fixture,a.plan.source])!==fingerprint([b.plan.parentRun,b.plan.fixture,b.plan.source]))
    throw invalid();
  return {a,b};
}

function reference(pair:Pair,review:Review,identical:boolean):ComparisonRef {
  const vote=identical?'tie':blindOutcome(review.blind);
  return {...pair,comparisonId:fingerprint(pair),
    preference:vote==='loss'?'left':vote==='win'?'right':vote,
    ...(review.blind?.gap?{gap:review.blind.gap}:{})};
}

function read(storage:EvaluationStorage,project:string,pair:Pair) {
  return storage(storage.files.open(project),db=>{
    const row=db.read('comparison',fingerprint(pair));
    if (!row) return;
    const value=row.value as {pair:Pair;review:Review;identical:boolean};
    if (!value?.pair || fingerprint(value.pair)!==fingerprint(pair) ||
        !value.review || typeof value.identical!=='boolean') throw invalid();
    const {blind}=value.review;
    if (value.identical ? !!blind : !blind || !verifiedMapping(db,blind,[pair.left.trialId,pair.right.trialId])) throw invalid();
    const ref=reference(pair,value.review,value.identical);
    if (!isComparisonRef(ref)) throw invalid();
    return ref;
  });
}

// Rechecking a recommendation is read-only. Missing records cannot start a model.
export function readComparison(storage:EvaluationStorage,project:string,left:TrialReference,right:TrialReference) {
  const pair={left,right};
  const result=read(storage,project,pair);
  if (result) comparable(storage,project,pair);
  return result;
}

export async function compareBlind(storage:EvaluationStorage,project:string,left:TrialReference,right:TrialReference,
  ports:EvaluationPorts,signal:AbortSignal) {
  const pair={left,right};
  const {a,b}=comparable(storage,project,pair);
  const prior=read(storage,project,pair);
  if (prior) return prior;
  const record=readEvaluation(storage,right.evaluationId);
  const {plan}=record;
  const input=reviewMaterials(storage.files,record,b.trial,a.trial);
  const file=plan.blind!.path;
  const first=input.reviewText(left.trialId,a.trial.artifacts,file);
  const second=input.reviewText(right.trialId,b.trial.artifacts,file);
  const identical=!!first && first===second;
  const review:Review={};
  if (!identical) {
    const verified=await verifyReviewer(plan,ports,signal);
    const context={...verified,...reviewer(plan),signal,timeoutMs:plan.trialTimeoutMs,reserveSession:ports.reserveSession};
    review.blind=await reviewPair(storage,ports.evaluator,context,{...input,otherPlan:a.plan},review,a.trial,b.trial);
  }
  if (signal.aborted) throw new CoreError('CANCELLED','Blind comparison interrupted.');
  comparable(storage,project,pair);
  const result=reference(pair,review,identical);
  storage(storage.files.open(project),db=>db.save('comparison',result.comparisonId,{pair,review,identical},0));
  return result;
}

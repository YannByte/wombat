import {evaluationBudget,sessionBudget} from '@wombat/evaluation';
import {outsideProject} from '@wombat/workspace';
import { isImprovementPlan } from '@wombat/protocol/records';
import {CoreError, type EvaluationPlan, type EvaluationResult} from '@wombat/protocol/contracts';
import {fingerprint} from '@wombat/runtime';
import {type ImprovementStorage} from '../storage.js';

export type ImprovementPlan=NonNullable<EvaluationResult['improvement']>;
const damaged=()=>new CoreError('INVALID_RECORD','The frozen improvement plan cannot be verified.');

// Save the immutable policy before publishing a baseline that refers to it.
// A retry can reuse the same policy without a cross-plugin transaction.
export function freezeImprovement(storage:ImprovementStorage,project:string,policy:ImprovementPlan) {
  outsideProject(storage.files,project);
  if (!isImprovementPlan(policy)) throw new CoreError('INVALID_ARGUMENT','Invalid improvement plan.');
  const workspace=storage.files.open(project);
  const id=fingerprint(policy);
  storage(workspace,db=>{
    const row=db.read('plan',id);
    if (!row) db.save('plan',id,policy,0);
    else if (!row.value || typeof row.value!=='object' || fingerprint(row.value)!==id) throw damaged();
  });
  return id;
}

export function readImprovement(storage:ImprovementStorage,plan:EvaluationPlan):ImprovementPlan {
  const id=plan.contextSha256;
  if (!id || plan.mode!=='baseline') throw new CoreError('INVALID_ARGUMENT','Select a baseline with an improvement plan.');
  outsideProject(storage.files,plan.project);
  const improvement=storage(storage.files.open(plan.project),db=>db.read('plan',id)?.value);
  if (!isImprovementPlan(improvement) || fingerprint(improvement)!==id) throw damaged();
  return improvement;
}

export function describeEvaluation(storage:ImprovementStorage,result:EvaluationResult):EvaluationResult {
  return result.plan.contextSha256 ? {...result,improvement:readImprovement(storage,result.plan)} : result;
}

export function improvementBudget(result:EvaluationResult,policy:ImprovementPlan) {
  return sessionBudget(policy.reuseBaseline?0:evaluationBudget(result).minimum,policy.estimate.sessions,policy.budget.maxSessions);
}

import {CoreError,type EvaluationResult,type SuiteResult} from '@wombat/protocol/contracts';

export const defaultTrialTimeoutMs=120000;

// Each reviewer needs one session. The estimate reserves one more for an invalid reply.
export function trialCost(sides:number,content:boolean,blind:boolean) {
  const reviews=(content?sides:0)+Number(blind);
  return {minimum:sides+reviews,estimated:sides+2*reviews};
}

export function sessionBudget(minimum:number|null,estimated:number,allowed:number) {
  return {minimum,estimated,allowed,warning:estimated>allowed?'INSUFFICIENT_BUDGET':undefined};
}

export function requireBudget(budget:ReturnType<typeof sessionBudget>) {
  if (budget.minimum!==null && budget.allowed<budget.minimum)
    throw new CoreError('INSUFFICIENT_BUDGET','Cannot start the first complete trial or pair.',budget);
}

export function evaluationBudget(result:SuiteResult|EvaluationResult) {
  if (result.kind==='suite') {
    const first=result.rows.find(row=>row.status!=='skipped');
    return sessionBudget(first?.minimumSessions??null,result.estimatedSessions,result.maxSessions);
  }
  const {plan}=result;
  const cost=trialCost(plan.specs.length,!plan.probeOnly && !!plan.reviews?.content,
    !plan.probeOnly && plan.mode==='compare' && !!plan.blind);
  return sessionBudget(cost.minimum,cost.estimated,plan.maxSessions);
}

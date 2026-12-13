import type { EvaluationPlan } from '@wombat/protocol/contracts';

type Plan=Pick<EvaluationPlan,'model'|'effort'|'speed'|'reviewerModel'|'reviewerEffort'>;

export function reviewer(plan:Plan) {
  return {model:plan.reviewerModel??plan.model,effort:plan.reviewerEffort??plan.effort,speed:plan.speed};
}

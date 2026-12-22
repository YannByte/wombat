import type { EvaluationPlan } from '../contracts.js';
import { selectAgent, type AgentSelection } from '@wombat/runtime';

type Plan=AgentSelection & Pick<EvaluationPlan,'reviewerAgent'|'reviewerModel'|'reviewerEffort'|'reviewerSpeed'>;

export function reviewer(plan:Plan) {
  return selectAgent(plan,{agent:plan.reviewerAgent,model:plan.reviewerModel,
    effort:plan.reviewerEffort,speed:plan.reviewerSpeed});
}

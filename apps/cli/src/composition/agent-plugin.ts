import type {AgentRequest} from '@wombat/protocol';
import type {EvaluationLookup} from '@wombat/evaluation';

// Continuations always use the agent frozen in the plan.
export function agentFor(request:Exclude<AgentRequest['params'],{action:'improvement_resume'}>|import('@wombat/improvement').ResumeCommand,lookup:EvaluationLookup) {
  const forPlan=(id:string)=>lookup.plan(id).agent;
  switch (request.action) {
    case 'skill_evaluate': case 'improvement_plan':
    case 'evaluation_plan': case 'suite_plan': return request.agent;
    case 'evaluation_status': case 'evaluation_run': case 'evaluation_rerun': case 'evaluation_resume': return forPlan(request.evaluationId);
    case 'exploration_status': case 'exploration_stop': case 'exploration_cancel': case 'exploration_pause':
    case 'improvement_start': case 'improvement_resume': case 'exploration_submit': return 'baseline' in request?forPlan(request.baseline.evaluationId):undefined;
    case 'suite_status': case 'suite_run': case 'suite_resume':
      return lookup.suite(request.project,request.suiteRunId);
    default: return undefined;
  }
}

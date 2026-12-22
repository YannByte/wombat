import {allocations} from '../batch.js';
import {runStatus} from '@wombat/evaluation';
import {stampRun} from '@wombat/runtime';
import type {EvaluationPlan,ExplorationResult} from '../contracts.js';

const limits=['TIME_LIMIT','EXPLORATION_EXPIRED','SESSION_LIMIT','EVALUATION_TIMEOUT'];
const stalled=['NO_CANDIDATE','NO_DELIVERY','RETAIN_BASELINE','INSUFFICIENT_EVIDENCE','REVIEW_UNAVAILABLE'];
export function stampExploration(plan:EvaluationPlan,s:ExplorationResult) {
  const {maxSessions,timeoutMs,steps}=s.budget;
  const children=allocations(s);
  const partial=steps!==undefined && s.completedSteps<steps;
  const succeeded=s.status==='stopped' && (s.reason==='DELIVERY_SELECTED' && !!s.selection?.selected || s.reason==='TRIAL_READY');
  stampRun(s,succeeded?{status:'completed',reason:partial?'no_progress':'goal_reached'}:runStatus(s,limits,stalled),s.planId?s.explorationId:s.baseline.runId,{plan,baseline:s.baseline,assembly:s.assemblySha256},
    {maxSessions,timeoutMs,steps},children,undefined,s.completedSteps);
}

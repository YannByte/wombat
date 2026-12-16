import {allocations} from '../batch.js';
import {runStatus,stampRun} from '@wombat/runtime';
import type {EvaluationPlan,ExplorationResult} from '@wombat/protocol/contracts';

const limits=['TIME_LIMIT','EXPLORATION_EXPIRED','SESSION_LIMIT','EVALUATION_TIMEOUT'];
const stalled=['DELIVERY_SELECTED','NO_CANDIDATE','NO_DELIVERY','RETAIN_BASELINE','INSUFFICIENT_EVIDENCE','REVIEW_UNAVAILABLE'];
export function completedVerification(s:ExplorationResult) {
  return s.status==='stopped' && s.final?.status==='recommended' && !!s.recommendation &&
    (s.decision==='verify' && s.reason==='REVISION_VERIFIED' ||
      s.decision==='select' && !!s.selection?.selected && s.reason==='DELIVERY_SELECTED');
}

// A recommendation and its successful stop must be committed together.
export function withholdRecommendation(s:ExplorationResult) {
  if (completedVerification(s)) return;
  if (!s.recommendation && s.final?.status!=='recommended' && !(s.status==='stopped' && s.final?.status==='pending')) return;
  delete s.recommendation;
  const pending=s.status!=='stopped';
  s.final={attemptId:s.final?.attemptId,status:pending?'pending':'unverified',
    reason:pending?'PENDING_VALIDATION':s.reason??'CHANGE_UNVERIFIED'};
}

export function stampExploration(plan:EvaluationPlan,s:ExplorationResult) {
  const {maxSessions,timeoutMs,steps}=s.budget;
  const children=allocations(s);
  const partial=steps!==undefined && s.completedSteps<steps;
  withholdRecommendation(s);
  const succeeded=completedVerification(s);
  stampRun(s,succeeded?{status:'completed',reason:partial?'no_progress':'goal_reached'}:runStatus(s,limits,stalled),s.baseline.runId,{plan,baseline:s.baseline,assembly:s.assemblySha256},
    {maxSessions,timeoutMs,steps},children,undefined,s.completedSteps);
}

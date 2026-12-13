import {runStatus,stampRun} from '@wombat/runtime';
import type {EvaluationPlan,ExplorationResult} from '@wombat/protocol/contracts';

const limits=['ROUND_LIMIT','TIME_LIMIT','EXPLORATION_EXPIRED','SESSION_LIMIT','EVALUATION_TIMEOUT'];
const stalled=['NO_NEW_HYPOTHESIS','RETAIN_EARLIER','RETAIN_BASELINE','INSUFFICIENT_EVIDENCE','REVIEW_UNAVAILABLE'];
export function stampExploration(plan:EvaluationPlan,s:ExplorationResult) {
  const {maxSessions,timeoutMs,maxRounds}=s.budget;
  const children=s.rounds.flatMap(round=>round.candidates.flatMap(c=>[
    ...c.allocation?[c.allocation]:[],...c.samples?.map(sample=>sample.allocation)??[],
  ]));
  stampRun(s,runStatus(s,limits,stalled),s.baseline.runId,{plan,baseline:s.baseline,assembly:s.assemblySha256},
    {maxSessions,timeoutMs,maxRounds},children,undefined,s.rounds.length);
}

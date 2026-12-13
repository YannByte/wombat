import type { RunState } from '@wombat/protocol/shared';
import type { Allocation } from '../budget.js';
import { fingerprint } from './operation.js';

export function runStatus(run:{status:string; reason?:string; recoverable?:boolean},
    exhausted:readonly string[], stalled:readonly string[]=[]):Pick<RunState,'status'|'reason'> {
  const {status,reason}=run;
  if (status==='running') return {status};
  if (status==='completed') return {status,reason:'goal_reached'};
  if (status==='planned'||status==='ready') return {status:'paused',reason:'awaiting_approval'};
  if (status==='awaiting_proposal'||status==='awaiting_review') return {status:'paused',reason:status};
  if (status==='interrupted'||status==='paused'||status==='cancelled'||'recoverable' in run && run.recoverable)
    return {status:'paused',reason:reason==='STEP_BUDGET'?'yielded':reason==='CANCELLED'?'cancelled':
      reason==='AWAITING_REVIEW'?'awaiting_review':reason==='STEP_BUDGET_TOO_SMALL'?'step_budget_too_small':'interrupted'};
  if (reason==='STOPPED') return {status:'completed',reason:'stopped'};
  if (exhausted.includes(reason??''))
    return {status:'completed',reason:'budget_exhausted'};
  if (stalled.includes(reason??''))
    return {status:'completed',reason:'no_progress'};
  return {status:'failed',reason:reason?.toLowerCase()??'failed'};
}

// Derived in the same write as the owning checkpoint. Domain records retain
// their detailed reasons and are the only inputs to scheduling decisions.
export function stampRun(run:{runState?:RunState;startedAt?:string;sessions:number;elapsedMs:number;segmentId?:string},
  state:Pick<RunState,'status'|'reason'>,id:string,conditions:object,budget:RunState['budget'],children:Allocation[],
  parent?:RunState['parent'],rounds?:number) {
  const version=(run.runState?.version??0)+1;
  const updatedAt=new Date().toISOString();
  const createdAt=run.runState?.createdAt??run.startedAt??updatedAt;
  const reserved=children.reduce((n,c)=>n+(c.closed?0:c.allocated-c.spent),0);
  const usage={sessions:run.sessions,elapsedMs:run.elapsedMs,reserved,rounds};
  const continueToken=!parent && state.reason==='yielded' ?
    fingerprint({id,version,segment:run.segmentId,conditions,budget,usage}):undefined;
  run.runState={id,parent,...state,version,createdAt,updatedAt,budget,usage,continueToken};
}

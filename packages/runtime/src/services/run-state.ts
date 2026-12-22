import type { RunState } from '../contracts.js';
import type { Allocation } from '../budget.js';
import { fingerprint } from './operation.js';

// Derived in the same write as the owning checkpoint. Domain records retain
// their detailed reasons and are the only inputs to scheduling decisions.
export function stampRun(run:{runState?:RunState;startedAt?:string;sessions:number;elapsedMs:number;segmentId?:string},
  state:Pick<RunState,'status'|'reason'>,id:string,conditions:object,budget:RunState['budget'],children:Allocation[],
  parent?:RunState['parent'],steps?:number) {
  const version=(run.runState?.version??0)+1;
  const updatedAt=new Date().toISOString();
  const createdAt=run.runState?.createdAt??run.startedAt??updatedAt;
  const reserved=children.reduce((n,c)=>n+(c.closed?0:c.allocated-c.spent),0);
  const usage={sessions:run.sessions,elapsedMs:run.elapsedMs,reserved,steps};
  const continueToken=!parent && state.reason==='yielded' ?
    fingerprint({id,version,segment:run.segmentId,conditions,budget,usage}):undefined;
  run.runState={id,parent,...state,version,createdAt,updatedAt,budget,usage,continueToken};
}

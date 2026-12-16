import type {Improver} from '@wombat/improvement';
import {reflectionInstructions} from './reflection.js';
import {policy,settingsFor,type Direction} from './policy.js';
import {proposals,compositions,type Schedule} from './attempts.js';
import {CoreError} from '@wombat/protocol/contracts';

type Batch = {
  goal:string;
  stage:'probe'|'compose';
  verified:readonly string[];
  directions:readonly Direction[];
  width:number;
  remainingSteps:number;
  sessions:number;
  branchCost:number;
  composeCost:number;
};
export type Suggestion =
  | {kind:'stop';reason:string}
  | {kind:'probe';origin?:string;reason:string}
  | {kind:'compose';pool:readonly string[];reason:string};

export interface Strategy {
  batch:Schedule;
  next(state:Readonly<Batch>):Suggestion;
}

// Harness² owns the search policy. The caller checks every dispatch against
// the frozen scope and remaining credit before starting any work.
export const methodId='harness2';
export function harnessSquared(strategy:Strategy):Improver {
  return {
    id:methodId,task:policy,reflection:reflectionInstructions,
    async improve(context) {
      const task=context.task;
      if (!task) throw new CoreError('CAPABILITY_UNAVAILABLE','Task trials are required.');
      const {steps,budget,sessionCost:cost}=task;
      const {directions,full,strategy:mode}=settingsFor(budget);
      const width=mode==='parallel'?steps:1;
      if (full && !task.checkpoint().closed) await task.baseline(steps);
      let reason:string|undefined;
      for (;;) {
        const checkpoint=task.checkpoint();
        if (checkpoint.closed || context.signal.aborted) break;
        const pool=checkpoint.cursor?.pool;
        if (checkpoint.cursor && (!Array.isArray(pool) || !pool.length || new Set(pool).size!==pool.length ||
            Object.keys(checkpoint.cursor).length!==1 || pool.length!==directions.length*width))
          throw new CoreError('INVALID_RECORD','Invalid Harness² composition checkpoint.');
        const composing=Array.isArray(pool);
        const hasDelivery=()=>context.history().some(a=>a.role==='composition' && a.evidence);
        const vote=Number(full && (width>1 || hasDelivery()));
        const reserve=vote+(full && !composing?width*(1+cost('composer')):0);
        await task.dispatch(composing?compositions(pool,width,reserve):proposals(directions,width,reserve,strategy.batch));
        const result=await task.probe();
        if (!result) break;
        const count=context.history().filter(a=>a.role==='composition' && a.evidence).length;
        task.progress(count);
        if (!full || count>=steps) break;
        // Reserve the vote for the prospective pool before starting the next step.
        const sessions=context.remaining().sessions-Number(width>1 || hasDelivery());
        const next=strategy.next({verified:result.verified,goal:budget.goal,
          branchCost:result.trialCost+cost('proposer'),
          composeCost:result.trialCost+cost('composer'),stage:composing?'compose':'probe',
          directions,width,remainingSteps:steps-count,sessions});
        if (next.kind==='stop') {reason=next.reason;break;}
        task.advance(next.kind==='compose'?{cursor:{pool:[...next.pool]},origin:checkpoint.origin,reason:next.reason}:{origin:next.origin,reason:next.reason});
      }
      const history=context.history();
      return {
        candidates:history.flatMap(a=>a.revision?[a.revision]:[]),
        verify:full?undefined:history.find(a=>a.evidence && a.revision)?.attemptId,
        deliveries:full?history.flatMap(a=>a.role==='composition' && a.evidence?[a.evidence]:[]):undefined,
        gaps:history.flatMap(a=>a.evidence?[]:[a.reason]),reason,
      };
    },
  };
}

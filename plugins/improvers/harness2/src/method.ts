import {selectFiles} from './scope.js';
import type {Improver} from '@wombat/improvement';
import type {createPrompts} from './prompts/index.js';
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
export function harnessSquared(strategy:Strategy,prompts:ReturnType<typeof createPrompts>):Improver {
  return {
    id:methodId,selectFiles,...policy,...prompts,revision:'18.'+prompts.revision,
    async improve(context) {
      const {agents,evaluation,exploration}=context;
      if (!agents || !evaluation && exploration.verification!=='proposal') throw new CoreError('CAPABILITY_UNAVAILABLE','Task trials are required.');
      const {budget,options,goal}=exploration;
      const steps=budget.steps??1;
      const cost=agents.sessionCost;
      const {directions,full,suggest,quick,strategy:mode}=settingsFor({steps:budget.steps,options});
      const width=mode==='parallel'?steps:1;
      if (full && !context.checkpoint.load().closed) await evaluation!.baseline(steps);
      const findings=context.evidence.list().filter(f=>f.kind==='finding');
      const gaps=new Set<string>();
      let reason:string|undefined;
      for (;;) {
        const checkpoint=context.checkpoint.load();
        if (checkpoint.closed || context.signal.aborted) break;
        const pool=checkpoint.cursor?.pool;
        if (checkpoint.cursor && (!Array.isArray(pool) || !pool.length || new Set(pool).size!==pool.length ||
            Object.keys(checkpoint.cursor).length!==1 || pool.length!==directions.length*width))
          throw new CoreError('INVALID_RECORD','Invalid Harness² composition checkpoint.');
        const composing=Array.isArray(pool);
        const hasDelivery=()=>context.evidence.history().some(a=>a.role==='composition' && a.evidence);
        const position={steps:full?steps:undefined,round:mode==='sequential' && steps>1?checkpoint.completedSteps+1:undefined};
        const vote=Number(full && (width>1 || hasDelivery()));
        const reserve=vote+(full && !composing?width*(1+cost('composer')):0);
        await agents.invoke(composing?compositions(pool,width,reserve,position):
          proposals(directions,width,reserve,strategy.batch,steps===1?{}:position,suggest||quick,suggest));
        if (suggest) break;
        // Findings inform the proposal. Only frozen trial prerequisites can block a probe.
        if (context.checks && !context.signal.aborted) {
          for (const attempt of context.evidence.history()) {
            if (!attempt.revision || attempt.reason!=='PENDING_EXECUTION') continue;
            for (const {ref} of findings) {
              try {
                if (!context.checks.recheck(attempt.attemptId,ref)) gaps.add('FINDING_UNRESOLVED');
              } catch (error) {
                if (!(error instanceof CoreError) || error.code!=='CHECK_CONFLICT') throw error;
                gaps.add(error.code);
              }
            }
          }
        }
        const result=await evaluation!.probe();
        if (!result) break;
        const count=context.evidence.history().filter(a=>a.role==='composition' && a.evidence).length;
        context.attempts.progress(count);
        if (!full || count>=steps) break;
        // Reserve the vote for the prospective pool before starting the next step.
        const sessions=context.budget.remaining().sessions-Number(width>1 || hasDelivery());
        const next=strategy.next({verified:result.verified,goal:goal.description,
          branchCost:result.trialCost+cost('proposer'),
          composeCost:result.trialCost+cost('composer'),stage:composing?'compose':'probe',
          directions,width,remainingSteps:steps-count,sessions});
        if (next.kind==='stop') {reason=next.reason;break;}
        context.checkpoint.save(next.kind==='compose'?{cursor:{pool:[...next.pool]},origin:checkpoint.origin,reason:next.reason}:{origin:next.origin,reason:next.reason});
      }
      const history=context.evidence.history();
      const nomination=history.find(a=>(suggest||a.evidence) && a.revision);
      const deliveries=history.flatMap(a=>a.role==='composition' && a.evidence?[a.evidence]:[]);
      return {
        candidates:full || nomination?history.flatMap(a=>a.revision?[a.attemptId]:[]):[],
        decision:full?{kind:'select',deliveries}:nomination?{kind:suggest?'review':'verify',attempt:nomination.attemptId}:{kind:'no_change'},
        gaps:[...gaps,...history.flatMap(a=>a.evidence||suggest&&a.revision?[]:[a.reason])],
        reason:reason??(full?'DELIVERY_POOL_READY':nomination?suggest?'BEHAVIOR_UNVERIFIED':'TRIAL_READY':'NO_CANDIDATE'),
      };
    },
  };
}

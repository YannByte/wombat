import {cacheMetrics,sumUsage,type Usage} from '@wombat/evaluation';
import type {ExplorationResult,ImprovementResult} from '@wombat/protocol/contracts';
import type {EvaluationEvidence} from '../service.js';
import {originals,revisions} from './batch-context.js';

export type UsageReader=Pick<EvaluationEvidence,'baselineUsage'|'childUsage'>;
type Call={role:string;source?:string;usage?:Usage};
type Summary=NonNullable<ImprovementResult['tokenUsage']>;

// A complete denominator is required for a rate. Missing counters never become
// zeroes, and a partial set of calls cannot establish the total cost.
function counts(calls:Call[],sessions=calls.length):Summary['total'] {
  const observed=calls.filter(c=>c.usage?.status==='observed').length;
  const result:Summary['total']={sessions,observed};
  if (!sessions || sessions!==calls.length) return result;
  const {status,...sum}=sumUsage(calls.map(c=>c.usage));
  if (status!=='observed') return result;
  if (calls.some(({usage:u})=>u?.cached!==undefined && u.input!==undefined && u.cached>u.input))
    delete sum.cached;
  return {...result,...sum,...cacheMetrics({status,...sum})};
}

export function tokenUsage(sessions:number,calls:Call[]):Summary {
  const isolated=calls.filter(c=>c.source!=='current');
  const roles=Array.from(new Set(isolated.map(c=>c.role))).sort()
    .map(role=>({role,...counts(isolated.filter(c=>c.role===role))}));
  return {total:counts(isolated,sessions),roles,currentSessionCalls:calls.length-isolated.length,
    unattributedSessions:Math.max(0,sessions-isolated.length)};
}

export function explorationUsage(project:string,state:ExplorationResult,reader:UsageReader):Summary {
  const {baseline,batches,selection,pendingSelection}=state;
  const calls:Call[]=[...batches.flatMap(b=>b.calls),...selection?.attempts??pendingSelection?.attempts??[]];
  if (!state.planId) calls.push(...reader.baselineUsage(baseline).calls);
  const owner={project,parentRunId:baseline.runId};
  const seen=new Set<string>();
  const child=(id:string,spent:number,expected:Parameters<UsageReader['childUsage']>[1])=>{
    if (!spent || seen.has(id)) return;
    seen.add(id);
    const usage=reader.childUsage(id,expected);
    // A live child can be ahead of the parent's last settled checkpoint.
    if (usage.sessions===spent) calls.push(...usage.calls);
  };
  for (const control of [...state.controls??[],...batches.flatMap(originals).flatMap(a=>a.control?[a.control]:[])])
    child(control.evaluationId,control.allocation.spent,{...owner,control:true});
  for (const {allocation,evaluationId,changeId,revision} of batches.flatMap(revisions))
    if (evaluationId && allocation) child(evaluationId,allocation.spent,{...owner,baseline,changeId,revision});
  return tokenUsage(state.sessions,calls);
}

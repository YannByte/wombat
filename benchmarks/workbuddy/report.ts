import path from 'node:path';
import { digest, type Plan } from './plan.ts';
import { loadState, pairKey } from './run.ts';

const mean = (values:number[]) => values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;

export function report(plan:Plan, folder:string) {
  const rows = plan.orders.flatMap(({seed,tasks})=>tasks.map(task=>{
    const key = pairKey(plan,seed,task.id);
    const state = loadState(path.join(folder,key),key);
    const pick = state?.selection;
    const baseline = pick ? state?.scores[pick.baseline.delivery] : undefined;
    const selected = pick ? state?.scores[pick.selected.delivery] : undefined;
    const status = state?.pending ? 'awaiting review' : state?.failure ?? (baseline == null || selected == null ? 'unscored' : 'paired');
    const costs = state?.costs ?? [];
    const usage = (action:string) => {
      const calls = costs.filter(c=>c.action === action);
      const missing = calls.filter(c=>c.tokens === null).length;
      return { calls:calls.length, missing, tokens:missing || !calls.length ? null : calls.reduce((n,c)=>n+c.tokens!,0),
        waitMs:calls.reduce((n,c)=>n+(c.waitMs ?? 0),0),
        ms:calls.some(c=>c.elapsedMs===null)?null:calls.reduce((n,c)=>n+(c.elapsedMs ?? 0),0) };
    };
    const first = costs.find(c=>c.action === 'execute' && !c.failure);
    const internal = costs.filter(c=>c.action !== 'judge');
    const total = internal.length && internal.every(c=>c.tokens != null) ? internal.reduce((n,c)=>n+c.tokens!,0) : null;
    return { ...task,seed,key,status,baseline,selected,selection:pick,
      delta:status === 'paired' ? selected! - baseline! : null,
      usage:{executor:usage('execute'),improver:usage('advise'),judge:usage('judge'),
        baseline:first?.tokens ?? null,total,extra:total != null && first?.tokens != null ? total-first.tokens : null},
      evidence:costs };
  }));
  function summarize(items:typeof rows) {
    const valid = items.filter(r=>r.delta != null);
    const score = (values:number[])=>({ mean:mean(values),fullPassRate:mean(values.map(v=>Number(v===1))) });
    const usage = (role:'executor'|'improver'|'judge') => {
      const entries = items.map(row=>row.usage[role]);
      const missing = entries.reduce((n,c)=>n+c.missing,0);
      const calls = entries.reduce((n,c)=>n+c.calls,0);
      return {calls,missing,waitMs:entries.reduce((n,c)=>n+c.waitMs,0),
        ms:entries.some(c=>c.ms===null)?null:entries.reduce((n,c)=>n+(c.ms ?? 0),0),
        tokens:missing || !calls ? null : entries.reduce((n,c)=>n+(c.tokens??0),0)};
    };
    const count=(field:'proposals'|'executed'|'adopted')=>items.reduce((n,r)=>n+(r.selection?.counts?.[field]??0),0);
    const trials=valid.filter(r=>r.selection?.baseline.harness!==r.selection?.selected.harness);
    const repairs=items.filter(r=>r.selection?.candidates?.some(c=>c.round>1 && c.trial));
    const criteria=items.flatMap(r=>r.selection?.criteria ?? []);
    const selectionReviews=items.flatMap(item=>item.evidence.filter(c=>c.action==='advise'));
    const roles=Object.groupBy(selectionReviews,c=>c.role ?? 'unknown');
    const scoring={
      suite:plan.suite, internal:plan.improver, external:plan.judge,
      roleCalls:Object.fromEntries(Object.entries(roles).map(([key,calls])=>[key,calls?.length])),
    };
    return { planned:items.length,paired:valid.length,scoring,
      proposals:count('proposals'),candidateExecutions:count('executed'),adopted:count('adopted'),
      repairExecutions:repairs.length,repairAdoptions:repairs.filter(r=>r.selection?.counts.adopted).length,
      baselineCriteria:Object.fromEntries(Object.entries(Object.groupBy(criteria,c=>c.status)).map(([key,rows])=>[key,rows?.length])),
      newRevisionMeanDelta:mean(trials.map(r=>r.delta!)),newRevisionTies:trials.filter(r=>r.delta===0).length,
      usage:{executor:usage('executor'),improver:usage('improver'),judge:usage('judge')},
      unscored:items.filter(r=>r.baseline==null||r.selected==null).length,
      statuses:Object.fromEntries(Object.entries(Object.groupBy(items,r=>r.status)).map(([k,v])=>[k,v?.length])),
      baseline:score(valid.map(r=>r.baseline!)),after:score(valid.map(r=>r.selected!)),
      newRevisionPairs:valid.filter(r=>r.selection?.baseline.harness !== r.selection?.selected.harness).length,
      fullPassRateDelta:mean(valid.map(r=>Number(r.selected===1)-Number(r.baseline===1))),
      meanDelta:mean(valid.map(r=>r.delta!)),improved:valid.filter(r=>r.delta!>0).length,
      tied:valid.filter(r=>r.delta===0).length,regressed:valid.filter(r=>r.delta!<0).length,
      fallback:valid.filter(r=>r.selection?.baseline.harness === r.selection?.selected.harness).length };
  }
  const repeats = plan.orders.map(({seed})=>({seed,...summarize(rows.filter(r=>r.seed===seed))}));
  const values = repeats.flatMap(r=>r.meanDelta == null ? [] : [r.meanDelta]);
  const average = mean(values);
  const sd = average != null && values.length>1 ?
    Math.sqrt(values.reduce((s,n)=>s+(n-average)**2,0)/(values.length-1)) : null;
  return { fingerprint:digest(plan),plan,summary:summarize(rows),repeats,repeatMean:average,repeatSampleSD:sd,rows };
}

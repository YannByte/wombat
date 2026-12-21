import type { EvaluationTrial,EvaluationRun,SuiteResult,SkillEvaluation } from '@wombat/protocol/contracts';

export type Usage = NonNullable<EvaluationTrial['usage']>;
const keys = ['input','cached','output','reasoning','total'] as const;
export const missing: Usage = {status:'unavailable'};

export function sumUsage(values: (Usage | undefined)[]): Usage {
  if (!values.length || values.some(value=>value?.status !== 'observed')) return missing;
  const result: Usage = {status:'observed'};
  for (const key of keys) {
    const sum = values.reduce((n,value)=>n+(value?.[key] ?? NaN),0);
    if (Number.isSafeInteger(sum)) result[key] = sum;
  }
  return keys.some(key=>result[key] !== undefined) ? result : missing;
}

// All ratios use aggregate input, never an average of per-call percentages.
export function cacheMetrics({input,cached}:Usage) {
  if (input===undefined || cached===undefined || cached>input) return {};
  return {uncached:input-cached,...input>0?{cacheHitRate:cached/input}:{}};
}

export function evaluationUsage(usage:NonNullable<import('@wombat/protocol/contracts').EvaluationRun['usage']>) {
  return Object.fromEntries(Object.entries(usage).map(([key,value])=>[key,{...value,...cacheMetrics(value)}]));
}

// No review sessions cost zero. A session with missing counters remains unknown.
export function reviewUsage(values: (Usage | undefined)[]): Usage {
  return values.length ? sumUsage(values) : {status:'observed', input:0, cached:0, output:0, reasoning:0, total:0};
}

type Totals=NonNullable<EvaluationRun['usage']>;
type Aggregate=Totals['execution'];

// Never expose a subtotal as the cost of the whole run or use it for a cache rate.
function aggregate(values:(Aggregate|undefined)[]):Aggregate {
  const full=sumUsage(values);
  if (full.status==='observed') return full;
  const known=values.flatMap(v=>v?.status==='observed'?[v]:v?.observedSubtotal?
    [{status:'observed' as const,...v.observedSubtotal}]:[]);
  const {status,...observedSubtotal}=sumUsage(known);
  return status==='observed'?{...missing,observedSubtotal}:missing;
}

export function taskRowUsage(runs:EvaluationRun[],models=1):Totals {
  const trials=runs.flatMap(run=>run.trials);
  const side=(id:string,index:number)=>aggregate((models===2?runs[index]?.trials??[]:
    trials.filter(t=>t.specId===id)).map(t=>t.usage));
  const attempts=[...trials.flatMap(t=>t.attempts??[]),...runs.flatMap(run=>run.attempts??[])];
  return {execution:aggregate(trials.map(t=>t.usage)),baseline:side('baseline',0),candidate:side('candidate',1),
    overhead:attempts.length?aggregate(attempts.map(a=>a.usage)):reviewUsage([])};
}

export function skillRowUsage(results:SkillEvaluation[],paired:boolean,cursor?:number):Totals {
  const costs=(result:SkillEvaluation,side:'baseline'|'candidate')=>[
    ...result.timeouts?.filter(t=>t.side===side).map(t=>t.usage)??[],
    ...result.cases.flatMap((c,i)=>result===results.at(-1) && cursor!==undefined &&
      2*i+Number(side==='candidate')>=cursor?[]:[c[side].usage]),
  ];
  const left=costs(results[0],'baseline');
  const right=results[1]?costs(results[1],'baseline'):paired?costs(results[0],'candidate'):[];
  return {execution:aggregate([...left,...right]),baseline:aggregate(left),candidate:aggregate(right),overhead:reviewUsage([])};
}

export function suiteUsage(s:SuiteResult):Totals {
  const rows=s.rows.filter(row=>row.usage||row.children?.some(child=>child.spent));
  const sum=(key:keyof Totals)=>aggregate(rows.map(row=>row.usage?.[key]));
  return {execution:sum('execution'),overhead:sum('overhead'),baseline:sum('baseline'),candidate:sum('candidate')};
}

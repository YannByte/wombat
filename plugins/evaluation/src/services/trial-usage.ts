import type { EvaluationTrial } from '@wombat/protocol/contracts';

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

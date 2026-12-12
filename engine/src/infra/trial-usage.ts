import type { EvaluationTrial } from '@wombat/protocol';
import { object } from './workspace-inventory.js';

export type Usage = NonNullable<EvaluationTrial['usage']>;
const keys = ['input','cached','output','reasoning','total'] as const;
export const missing: Usage = {status:'unavailable'};

export function nativeUsage(raw: unknown): Usage {
  if (!object(raw)) return missing;
  const result: Usage = {status:'observed'};
  const values = [raw.inputTokens ?? raw.input_tokens,raw.cachedInputTokens ?? raw.cache_read_input_tokens,
    raw.outputTokens ?? raw.output_tokens,raw.reasoningOutputTokens ?? raw.reasoning_tokens,raw.totalTokens ?? raw.total_tokens];
  for (const [i,key] of keys.entries()) {
    const n = values[i];
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) result[key] = n;
  }
  return keys.some(key=>result[key] !== undefined) ? result : missing;
}

export function sumUsage(values: (Usage | undefined)[]): Usage {
  if (!values.length || values.some(value=>value?.status !== 'observed')) return missing;
  const result: Usage = {status:'observed'};
  for (const key of keys) {
    const sum = values.reduce((n,value)=>n+(value?.[key] ?? NaN),0);
    if (Number.isSafeInteger(sum)) result[key] = sum;
  }
  return keys.some(key=>result[key] !== undefined) ? result : missing;
}

// No review sessions cost zero. A session with missing counters remains unknown.
export function reviewUsage(values: (Usage | undefined)[]): Usage {
  return values.length ? sumUsage(values) : {status:'observed', input:0, cached:0, output:0, reasoning:0, total:0};
}

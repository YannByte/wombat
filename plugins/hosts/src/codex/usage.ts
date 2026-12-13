import {object,type SessionUsage} from '@wombat/runtime';

const missing:SessionUsage={status:'unavailable'};
const keys = ['input','cached','output','reasoning','total'] as const;
export function nativeUsage(raw: unknown): SessionUsage {
  if (!object(raw)) return missing;
  const result: SessionUsage = {status:'observed'};
  const values = [raw.inputTokens ?? raw.input_tokens,raw.cachedInputTokens ?? raw.cache_read_input_tokens,
    raw.outputTokens ?? raw.output_tokens,raw.reasoningOutputTokens ?? raw.reasoning_tokens,raw.totalTokens ?? raw.total_tokens];
  for (const [i,key] of keys.entries()) {
    const n = values[i];
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) result[key] = n;
  }
  return keys.some(key=>result[key] !== undefined) ? result : missing;
}

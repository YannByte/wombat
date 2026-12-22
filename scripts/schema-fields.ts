// Reused by the schema generator only. Product records live with their owners.
export const text = { type: 'string' };
export const integer = { type: 'integer', minimum: 1, maximum: 1000000 };
export const bool = { type: 'boolean' };
export const optional = (schema: object) => ({ schema });
export const list = (items: object, maxItems = 64) => ({ type: 'array', items, maxItems });
export const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const nullableDigest = { anyOf: [digest, { type: 'null' }] };
export const content = { type: 'string', maxLength: 131072 };
export const note = { type: 'string', minLength: 1, maxLength: 512 };
export const operationId = optional({type:'string',pattern:'^[a-zA-Z0-9._:-]{1,128}$'});
export const stepBudgetMs=optional({type:'integer',minimum:1,maximum:1800000});
export const continueToken=optional(digest);
export const activationVersion = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
export const enumOf = (...values: string[]) => ({ type: 'string', enum: values });
export const property = (value: string) => ({ type: 'string', const: value });
export const ref = (name: string) => ({ $ref: '#/definitions/' + name });
export const shape = (fields: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.entries(fields).filter(([, value]) => !('schema' in value)).map(([name]) => name),
  properties: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, 'schema' in value ? value.schema : value])),
});
export const agent = enumOf('codex', 'claude-code', 'dsh', 'antigravity');
export const count = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
export const adviceSource=enumOf('current','isolated');
export const role={type:'string',pattern:'^[a-z][a-z0-9_.-]{0,63}$'};
export const effort=optional({type:'string',pattern:'^[a-z][a-z0-9_-]{0,31}$'});
export const generation={effort,speed:optional(property('fast'))};
export const counters={input:optional(count),cached:optional(count),output:optional(count),reasoning:optional(count),total:optional(count)};
export const usage = shape({status:enumOf('observed','unavailable'),...counters});
export const aggregate = shape({status:enumOf('observed','unavailable'),...counters,observedSubtotal:optional(shape(counters))});
export const totals = shape({execution:aggregate, overhead:aggregate, baseline:optional(aggregate), candidate:optional(aggregate)});
export const runState=optional(ref('RunState'));

export const evaluationRef = shape({ evaluationId: text, runId: text, trialId: text, assessmentId:digest });

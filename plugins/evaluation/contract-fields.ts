import {
  agent, digest, effort, enumOf, generation, integer, list, note, operationId, optional, shape,
  text,
} from '../../scripts/schema-fields.ts';
import {
  blind, companions, criteria, lessonRefs, requires, selection, source,
} from '../workspace/contract-fields.ts';

export const trialRef=shape({evaluationId:text,runId:text,trialId:text});
export {evaluationRef} from '../../scripts/schema-fields.ts';
export const trialTimeout = { type: 'integer', minimum: 1000, maximum: 300000 };
export const runTimeout = { type: 'integer', minimum: 1000, maximum: 1200000 };
export const attemptsLimit = { type: 'integer', minimum: 1, maximum: 8 };
export const execution={...generation,reviewerAgent:optional(agent),reviewerEffort:effort,reviewerSpeed:generation.speed,reviewerModel:optional(note)};
export const prerequisiteRef=shape({checkId:note,rules:{...list(note,32),minItems:1,uniqueItems:true}});
export const task = {
  companions,
  staticCheck:optional(prerequisiteRef),
  operationId, ...selection,
  taskKey: optional(note), lessons: optional(lessonRefs), ...execution,
  agent, model: note, prompt: { type: 'string', minLength: 1, maxLength: 8192 }, files: optional(list(note, 128)), requires, criteria,
  source: optional(source), blind: optional(blind), trialTimeoutMs: optional(trialTimeout),
  runTimeoutMs: optional(runTimeout), maxSessions:optional(integer), maxAttempts: optional(attemptsLimit),
};
export const purpose=enumOf('improve','preserve','observe');
export const ratio={type:'number',minimum:0,maximum:1};
export const delta={type:'number',minimum:-1,maximum:1};

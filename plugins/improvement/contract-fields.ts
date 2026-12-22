import {
  adviceSource, generation, agent, count, digest, effort, enumOf, list, note, optional, role, shape,
} from '../../scripts/schema-fields.ts';
import {
  evaluationRef,
} from '../evaluation/contract-fields.ts';

export const explorationTimeout = { type: 'integer', minimum: 1000, maximum: 3600000 };
export const properties={type:'object',maxProperties:24,propertyNames:{type:'string',pattern:'^[a-zA-Z][a-zA-Z0-9_-]{0,63}$'}};
export const methodData={...properties,additionalProperties:{oneOf:[note,list(note,100)]}};
export const editScope=optional(shape({
  source:enumOf('explicit','discovery'),sha256:digest,
  files:list(shape({path:note,components:list(note,8),trial:note,action:enumOf('create','edit','read'),reason:note}),8),
  dependencies:list(note,40),gaps:list(note,40),
}));
export const methodPreview=optional(shape({editScope,mode:note,stop:note,deliverable:note,sessions:count,direction:optional(note)}));
export const methodSettings={reuse:optional(digest),reuseBaseline:optional(evaluationRef),options:optional(methodData),currentRoles:optional({...list(role,16),uniqueItems:true})};
export const steps=optional({type:'integer',minimum:1,maximum:50});
export const issueRef=optional(shape({diagnosisId:note,issueId:digest}));
export const findingRefs=optional({...list(shape({checkId:note,findingId:digest}),8),minItems:1});
export const budgetFields = {
  ...methodSettings,steps,findings:findingRefs,issue:issueRef,deliveryChecks:optional(note),
  improverAgent:optional(agent),improverEffort:effort,improverSpeed:generation.speed,
  improverSource:optional(adviceSource),
  maxConcurrency:optional({type:'integer',minimum:1,maximum:100}),
  improverModel:optional(note),
  goal: note, preserve: note,
  maxSessions: { type: 'integer', minimum: 1, maximum: 100 },
  timeoutMs: explorationTimeout,
};
export const exploration=shape(budgetFields);
export const verification=shape({
  kind:enumOf('behavioral','static'),status:enumOf('pending','passed','failed','unverified','unchanged'),
  reason:note,attemptId:optional(note),reference:optional(evaluationRef),recheckId:optional(note),
});

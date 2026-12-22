import {
  bool, digest, enumOf, integer, list, note, optional, property, shape, text,
} from '../../scripts/schema-fields.ts';

export const probeCase = shape({
  id: note, prompt: { type: 'string', minLength: 1, maxLength: 2048 },
  kind: enumOf('positive', 'negative', 'explicit'),
  split: optional(enumOf('development', 'holdout')),
});
export const commandCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'), mandatory: optional(bool),
  kind: property('command'), command: { type: 'string', minLength: 1, maxLength: 2048 } });
export const artifactCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'), mandatory: optional(bool),
  kind: property('artifact'), path: note, expectedSha256: optional(digest) });
export const contentCriterion = shape({ id: note, purpose: enumOf('improve', 'preserve'), mandatory: optional(bool),
  kind: property('content'), path: note, rubric: note });
export const criteria = { type: 'array', minItems: 1, maxItems: 8, items: { oneOf: [commandCriterion, artifactCriterion, contentCriterion] } };
export const blind = shape({ path: note, dimensions: { ...list(note, 4), minItems: 1, uniqueItems: true } });
export const source = shape({ path: note, line: optional(integer) });
export const lessonRef = shape({ lessonId: note, revision: digest });
export const lessonRefs = { ...list(lessonRef, 4), minItems: 1 };
export const taskPrompt = {type:'string',minLength:1,maxLength:8192};
export const loading = enumOf('workspace','workspace+user');
export const requires=optional({...list({type:'string',pattern:'^[a-z][a-z0-9.-]{0,47}$'},16),uniqueItems:true});
export const selection = { effectiveScope:optional(loading), userFiles:optional(list(note,8)) };
export const companions=optional({...list(note,7),minItems:1,uniqueItems:true});
export const parent = shape({ changeId: text, revision: digest });
export const caseType = enumOf('task','skill_trigger');
export const inputMode = enumOf('workspace_ref','frozen_fixture');
export const tags = list(note,8);
export const caseStatus = enumOf('active','archived');
export const filter = {target:optional(note),tags:optional(tags),caseType:optional(caseType),status:optional(caseStatus)};
export const details = {requires,prompt:optional(taskPrompt),files:optional(list(note,32)),criteria:optional(criteria),
  blind:optional(blind),probes:optional(list(probeCase,24)),inputMode:optional(inputMode)};
export const identity = {project:text,caseId:note,revision:digest};

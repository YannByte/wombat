import {
  agent, bool, enumOf, list, note, optional, property, shape,
} from '../../scripts/schema-fields.ts';

export const actions = [
  shape({action:property('agent_list')}),
  shape({action:property('model_list'),agent}),
];

export const definitions = {
  AgentList:shape({kind:property('agents'),agents:list(shape({
    agent,availability:enumOf('available','unavailable','unknown'),
    login:optional(enumOf('signed_in','signed_out','api_key','gateway','unknown')),version:optional(note),gap:optional(note),
    capabilities:shape({harness:bool,trace:bool,models:bool,execution:bool,readOnly:bool,skill:bool}),
  }),8)}),
  ModelList:shape({kind:property('models'),agent,gap:optional(note),models:list(shape({
    model:note,efforts:list(note,32),fast:enumOf('supported','unsupported','unknown'),
  }),1024)}),
};
export const results = ['AgentList', 'ModelList'] as const;

import {CoreError,type AgentId} from '@wombat/protocol/shared';
import type {ModelSettings} from './session.js';
import {note} from './call.js';

export type AgentSelection=Readonly<{agent:AgentId;model:string} & ModelSettings>;

// A product owns its model IDs. Changing product or model resets unspecified
// settings so a new role never inherits an incompatible execution profile.
export function selectAgent(base:AgentSelection,choice:Partial<AgentSelection>):AgentSelection {
  const agent=choice.agent??base.agent;
  const model=choice.model??(agent===base.agent?base.model:undefined);
  if (!note(model) || model.trim()!==model)
    throw new CoreError('INVALID_ARGUMENT','Select a model for the requested Agent.');
  const same=agent===base.agent && model===base.model;
  return {agent,model,effort:choice.effort??(same?base.effort:undefined),
    speed:choice.speed??(same?base.speed:undefined)};
}

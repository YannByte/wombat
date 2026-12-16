import {CoreError} from '@wombat/protocol/contracts';
import type {TaskContext,TaskPolicy} from '@wombat/improvement';
import {instructions} from './instructions.js';

type Settings=Pick<TaskContext['budget'],'steps'|'options'>;
export type Direction='invariant'|'domain-specific';

export function settingsFor(input:Settings) {
  const options=input.options??{};
  const directions=options.directions??['invariant','domain-specific'];
  const strategy=options.strategy;
  if (Object.keys(options).some(key=>key!=='strategy' && key!=='directions') ||
      strategy!==undefined && strategy!=='sequential' && strategy!=='parallel' ||
      !Array.isArray(directions) || !directions.length || directions.length>2 ||
      new Set(directions).size!==directions.length ||
      !directions.every((d):d is Direction=>d==='invariant'||d==='domain-specific'))
    throw new CoreError('INVALID_ARGUMENT','Invalid Harness² strategy or proposal directions.');
  const full=directions.length===2;
  if (!full && (input.steps || strategy))
    throw new CoreError('INVALID_ARGUMENT','A single proposal control has no strategy or step count.');
  const sessions=full?['proposer','composer']:['proposer'];
  return {full,directions,sessions,strategy:full?strategy??'sequential':undefined};
}

export const policy:TaskPolicy={
  instructions,
  plan(input) {
    const {directions,full,sessions,strategy}=settingsFor(input);
    const options:NonNullable<Settings['options']>={directions};
    if (strategy) options.strategy=strategy;
    return {options,steps:full?input.steps??1:undefined,
      sessions,probeOnly:full,blind:full,deliveryRoles:full?['composition']:[]};
  },
};

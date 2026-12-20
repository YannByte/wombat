import {CoreError} from '@wombat/protocol/contracts';
import type {Improver,MethodOptions} from '@wombat/improvement';
import {resolveDomain} from './prompts/domains/index.js';

type Settings={steps?:number;options?:MethodOptions};
export type Direction='invariant'|'domain-specific';

export function settingsFor(input:Settings) {
  const options=input.options??{};
  const directions=options.directions??['invariant','domain-specific'];
  const strategy=options.strategy;
  if (Object.keys(options).some(key=>!['strategy','directions','domain','category'].includes(key)) ||
      strategy!==undefined && strategy!=='sequential' && strategy!=='parallel' ||
      !Array.isArray(directions) || !directions.length || directions.length>2 ||
      new Set(directions).size!==directions.length ||
      !directions.every((d):d is Direction=>d==='invariant'||d==='domain-specific'))
    throw new CoreError('INVALID_ARGUMENT','Invalid Harness² strategy or proposal directions.');
  const full=directions.length===2;
  if (!full && (input.steps || strategy))
    throw new CoreError('INVALID_ARGUMENT','A single proposal control has no strategy or step count.');
  const sessions=full?['proposer','composer']:['proposer'];
  return {full,directions,sessions,domain:resolveDomain(options),strategy:full?strategy??'sequential':undefined};
}

export const policy:Pick<Improver,'plan'>={
  plan(request,config) {
    const input={steps:request.budget.steps,options:config};
    const {directions,full,sessions,strategy,domain}=settingsFor(input);
    const options:NonNullable<Settings['options']>={directions,...domain.options};
    if (strategy) options.strategy=strategy;
    const capabilities:ReturnType<Improver['plan']>['capabilities']=[
      'evidence.read','revision.register','agent.invoke','evaluation.execute',
    ];
    if (full) capabilities.push('evaluation.compare');
    if (directions.includes('domain-specific') && request.feedback.some(f=>f.kind==='correction'))
      capabilities.push('evidence.correction');
    if (request.feedback.some(f=>f.kind==='finding')) capabilities.push('check.recheck');
    const {costs}=request;
    const isolated=(role:string)=>Number(!costs?.currentByDefault && !costs?.currentRoles.includes(role));
    const k=input.steps??1;
    // Each full step includes the control, both probes and a fresh composition.
    // A single direction grades the primary pair directly.
    const search=full?k*(4+2*isolated('proposer')+isolated('composer'))+Number(k>1):isolated('proposer');
    const assessment=full?0:costs?.pair??2;
    return {options,steps:full?input.steps??1:undefined,
      roles:sessions,verification:'behavioral',
      capabilities,
      estimate:{sessions:search+assessment},
      probeOnly:full,blind:full,deliveryRoles:full?['composition']:[]};
  },
};

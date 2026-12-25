import {CoreError} from '@wombat/runtime/contracts';
import type {Improver,MethodOptions} from '@wombat/improvement';
import {resolveDomain} from './prompts/domains/index.js';

type Settings={goal?:string;steps?:number;options?:MethodOptions};
export type Direction='invariant'|'domain-specific';

// A diagnosed entry needs one independently graded workflow comparison.
export const entryComparison = ():MethodOptions => ({directions:['invariant']});

export function settingsFor(input:Settings) {
  const options=input.options??{};
  // Explicit search controls request Full. A single pinned direction without a
  // mode retains the independently graded comparison used by detailed plans.
  const search=input.steps!==undefined || options.strategy!==undefined || options.directions?.length===2;
  const mode=options.mode??(options.directions?.length===1?undefined:search?'full':'quick');
  const suggest=mode==='suggest',quick=mode==='quick';
  const direction=/(?:流程|精简|重复|工具|步骤|效率|workflow|simplif|duplicate|tool|procedure)/i.test(input.goal??'')?'invariant':'domain-specific';
  const directions=options.directions??(suggest||quick?[direction]:['invariant','domain-specific']);
  const strategy=options.strategy;
  if (Object.keys(options).some(key=>!['mode','strategy','directions','domain','category'].includes(key)) ||
      mode!==undefined && !suggest && !quick && mode!=='full' ||
      strategy!==undefined && strategy!=='sequential' && strategy!=='parallel' ||
      !Array.isArray(directions) || !directions.length || directions.length>2 ||
      new Set(directions).size!==directions.length ||
      !directions.every((d):d is Direction=>d==='invariant'||d==='domain-specific'))
    throw new CoreError('INVALID_ARGUMENT','Invalid Harness² strategy or proposal directions.');
  const full=directions.length===2;
  if (full!==(mode==='full') || !full && (input.steps || strategy))
    throw new CoreError('INVALID_ARGUMENT','A single proposal control has no strategy or step count.');
  const sessions=full?['proposer','composer']:['proposer'];
  return {full,quick,suggest,directions,sessions,domain:resolveDomain(options),strategy:full?strategy??'sequential':undefined};
}

export const policy:Pick<Improver,'plan'>={
  plan(request,config) {
    const input={goal:request.goal.description,steps:request.budget.steps,options:config};
    const {directions,full,quick,suggest,sessions,strategy,domain}=settingsFor(input);
    const options:NonNullable<Settings['options']>={directions,...domain.options};
    if (full||quick||suggest) options.mode=full?'full':quick?'quick':'suggest';
    if (strategy) options.strategy=strategy;
    const capabilities:ReturnType<Improver['plan']>['capabilities']=[
      'evidence.read','revision.register','agent.invoke',
    ];
    if (!suggest) capabilities.push('evaluation.execute');
    if (full) capabilities.push('evaluation.compare');
    if ((suggest || directions.includes('domain-specific')) && request.feedback.some(f=>f.kind==='correction'))
      capabilities.push('evidence.correction');
    if (!suggest && request.feedback.some(f=>f.kind==='finding')) capabilities.push('check.recheck');
    const {costs}=request;
    const isolated=(role:string)=>Number(!costs?.currentByDefault && !costs?.currentRoles.includes(role));
    const k=input.steps??1;
    // Each full step includes the control, both probes and a fresh composition.
    // A single direction grades the primary pair directly.
    const search=full?k*(4+2*isolated('proposer')+isolated('composer'))+Number(k>1):isolated('proposer');
    const assessment=full||suggest?0:quick?2:costs?.pair??2;
    const estimate={sessions:search+assessment};
    const preview=typeof options.mode==='string'?{mode:options.mode,stop:suggest?'Propose':quick?'Probe':'Selection',
      deliverable:suggest?'unverified_revision':quick?'trial_comparison':'selected_delivery',
      direction:full?undefined:directions[0],...estimate}:undefined;
    return {options,steps:full?input.steps??1:undefined,
      roles:sessions,verification:suggest?'proposal':'behavioral',
      capabilities,
      estimate,preview,
      probeOnly:full||quick,blind:full,deliveryRoles:full?['composition']:[]};
  },
};

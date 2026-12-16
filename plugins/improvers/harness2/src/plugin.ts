import {settingsFor} from './policy.js';
import {sessionNeeds,type ImprovementCommand,type ImprovementPlan} from '@wombat/improvement';
import {CoreError} from '@wombat/protocol/contracts';
import {instructions} from './instructions.js';
import {fingerprint} from '@wombat/runtime';
import {defineComponent} from 'cordis';
import {parallelCompose} from './parallel-compose.js';
import {sequential} from './sequential.js';
import {harnessSquared,methodId} from './method.js';

export function harness2Plugin(parallel:boolean) {
  return defineComponent({
    name:methodId,revision:10,configuration:{parallel,
      prompts:fingerprint([instructions('proposer',{direction:'invariant'}),
        instructions('proposer',{direction:'domain-specific'}),instructions('composer',{})])},
    apply(ctx) {
      ctx.provide('improver',harnessSquared(parallel?parallelCompose:sequential));
    },
  });
}

export function harness2Binding(input:Extract<ImprovementCommand,{action:'improvement_plan'}>|Pick<ImprovementPlan,'method'|'budget'>) {
  if ('method' in input && input.method!==methodId)
    throw new CoreError('CAPABILITY_UNAVAILABLE','The frozen task method is not available.');
  const request='budget' in input?input.budget:input;
  const plan='exploration' in request?request.exploration:request;
  const {sessions,strategy}=settingsFor(plan);
  return {...sessionNeeds(sessions,request),method:harness2Plugin(strategy==='parallel')};
}

import {settingsFor} from './policy.js';
import {sessionNeeds,type ImprovementCommand,type ImprovementPlan} from '@wombat/improvement';
import {CoreError} from '@wombat/protocol/contracts';
import {createPrompts} from './prompts/index.js';
import {resolveDomain} from './prompts/domains/index.js';
import {defineComponent} from 'cordis';
import {parallelCompose} from './parallel-compose.js';
import {sequential} from './sequential.js';
import {harnessSquared,methodId} from './method.js';

export function harness2Plugin(parallel:boolean) {
  return builtinPlugin(parallel,resolveDomain());
}

function builtinPlugin(parallel:boolean,domain:ReturnType<typeof resolveDomain>) {
  const prompts=createPrompts(domain.prompts);
  return defineComponent({
    name:methodId,revision:13,configuration:{parallel,...domain.options,prompts:prompts.revision},
    apply(ctx) {
      ctx.provide('improver',harnessSquared(parallel?parallelCompose:sequential,prompts));
    },
  });
}

export function harness2Binding(input:Extract<ImprovementCommand,{action:'improvement_plan'}>|Pick<ImprovementPlan,'method'|'budget'>|{budget:ImprovementPlan['budget']}) {
  if ('method' in input && input.method!==methodId)
    throw new CoreError('CAPABILITY_UNAVAILABLE','The frozen task method is not available.');
  const request='budget' in input?input.budget:input;
  const plan='exploration' in request?request.exploration:request;
  const {sessions,strategy,domain}=settingsFor(plan);
  if ('method' in input && (plan.options?.domain!==domain.options.domain || plan.options?.category!==domain.options.category))
    throw new CoreError('CAPABILITY_UNAVAILABLE','The frozen Harness² domain is not available.');
  return {...sessionNeeds(sessions,request),method:builtinPlugin(strategy==='parallel',domain)};
}

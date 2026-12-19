import {defineComponent} from 'cordis';
import {localEnvironment,revision} from './provider.js';

export function localEnvironmentPlugin(execute:boolean) {
  return defineComponent({
    name:'environment.local',revision,inject:[],
    apply(ctx) {
      ctx.provide('environmentCheck',{bind:localEnvironment.bind});
      if (execute) ctx.provide('environment',{prepare:localEnvironment.prepare});
    },
  });
}

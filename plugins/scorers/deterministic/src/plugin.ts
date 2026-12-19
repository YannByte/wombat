import {defineComponent} from 'cordis';
import {judge} from './deterministic.js';

export const deterministicPlugin=defineComponent({
  name:'scorer.deterministic',revision:2,
  apply(ctx){ctx.provide('judge',judge);},
});

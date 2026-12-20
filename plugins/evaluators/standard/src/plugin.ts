import {defineComponent} from 'cordis';
import {standard} from './standard.js';

export const standardPlugin=defineComponent({
  name:'evaluator.standard',revision:2,
  apply(ctx){ctx.provide('evaluator',standard);},
});

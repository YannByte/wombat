import {defineComponent} from 'cordis';
import {standard} from './standard.js';

export const standardPlugin=defineComponent({
  name:'evaluator.standard',revision:1,
  apply(ctx){ctx.provide('evaluator',standard);},
});

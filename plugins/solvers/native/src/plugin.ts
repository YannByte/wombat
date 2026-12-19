import {defineComponent} from 'cordis';
import {solve} from './solve.js';

export const nativePlugin=defineComponent({
  name:'solver.native',revision:1,
  apply(ctx){ctx.provide('solver',solve);},
});

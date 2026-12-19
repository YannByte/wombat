import {defineComponent} from 'cordis';
import {blindReview,reviewPool} from './blind.js';

export const blindPlugin=defineComponent({
  name:'evaluator.blind',revision:5,inject:['structuredCall'],
  apply(ctx){
    ctx.provide('blindReview',blindReview.bind(null,ctx.structuredCall));
    ctx.provide('reviewPool',reviewPool.bind(null,ctx.structuredCall));
  },
});

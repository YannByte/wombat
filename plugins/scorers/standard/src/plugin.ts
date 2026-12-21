import {defineComponent} from 'cordis';
import {judge} from './deterministic.js';
import {grade} from './content.js';
import {blindReview,reviewPool} from './blind.js';

export const deterministicPlugin=defineComponent({
  name:'scorer.deterministic',revision:3,
  apply(ctx){ctx.provide('judge',judge);},
});

export const contentPlugin=defineComponent({
  name:'scorer.content',revision:6,inject:['structuredCall'],
  apply(ctx){ctx.provide('grade',grade.bind(null,ctx.structuredCall));},
});

export const blindPlugin=defineComponent({
  name:'scorer.blind',revision:7,inject:['structuredCall'],
  apply(ctx){
    ctx.provide('blindReview',blindReview.bind(null,ctx.structuredCall));
    ctx.provide('reviewPool',reviewPool.bind(null,ctx.structuredCall));
  },
});

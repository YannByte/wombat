import {defineComponent} from 'cordis';
import {judge} from './deterministic.js';
import {grade} from './content.js';
import {blindReview} from './blind.js';

export const deterministicPlugin=defineComponent({
  name:'evaluator.deterministic',revision:2,
  apply(ctx){ctx.provide('judge',judge);},
});

export const contentPlugin=defineComponent({
  name:'evaluator.content',revision:2,inject:['structuredCall'],
  apply(ctx){ctx.provide('grade',grade.bind(null,ctx.structuredCall));},
});

export const blindPlugin=defineComponent({
  name:'evaluator.blind',revision:2,inject:['structuredCall'],
  apply(ctx){ctx.provide('blindReview',blindReview.bind(null,ctx.structuredCall));},
});

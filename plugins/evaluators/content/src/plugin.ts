import {defineComponent} from 'cordis';
import {grade} from './content.js';

export const contentPlugin=defineComponent({
  name:'evaluator.content',revision:5,inject:['structuredCall'],
  apply(ctx){ctx.provide('grade',grade.bind(null,ctx.structuredCall));},
});

import {defineComponent} from 'cordis';
import {parallelCompose} from './parallel-compose.js';
import {sequential} from './sequential.js';

export const sequentialPlugin=defineComponent({
  name:'strategy.sequential',revision:2,
  apply(ctx){ctx.provide('strategy',sequential);},
});

export const parallelComposePlugin=defineComponent({
  name:'strategy.parallel-compose',revision:3,
  apply(ctx){ctx.provide('strategy',parallelCompose);},
});

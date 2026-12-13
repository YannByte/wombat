import {defineComponent} from 'cordis';
import {proposalAdvice,type HandoffFiles} from './advice.js';

declare module 'cordis' {
  interface Context {
    handoffFiles:HandoffFiles;
  }
}

export const proposerPlugin=(isolated:boolean,handoff:boolean)=>defineComponent({
  name:'improvement.proposer',revision:8,inject:[...handoff?['handoffFiles']:[],...isolated?['structuredCall']:[]],
  apply(ctx) { ctx.provide('proposer',proposalAdvice(handoff?ctx.handoffFiles:undefined,isolated?ctx.structuredCall:undefined)); },
});

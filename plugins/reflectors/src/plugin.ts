import {defineComponent} from 'cordis';
import type {Reflector} from '@wombat/improvement';
import {isolatedReflection} from './isolated.js';

declare module 'cordis' {
  interface Context { reflector:Reflector }
}

export const reflectorPlugin=defineComponent({
  name:'reflector.isolated',revision:3,inject:['structuredCall'],
  apply(ctx) { ctx.provide('reflector',isolatedReflection(ctx.structuredCall)); },
});

import {defineComponent} from 'cordis';
import {respond} from './request.js';

declare module 'cordis' {
  interface Context {nativeFrontend:typeof respond}
}
export const nativePlugin=defineComponent({
  name:'interface.native',revision:1,
  apply(ctx){ctx.provide('nativeFrontend',respond);}
});

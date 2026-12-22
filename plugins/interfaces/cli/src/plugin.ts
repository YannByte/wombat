import {defineComponent} from 'cordis';
import {runCli} from './cli.js';
import {withTerminal} from './session.js';
import type {Terminal} from './ports.js';

export type Frontend=(args:string[],terminal:Terminal)=>Promise<number>;
declare module 'cordis' {
  interface Context {frontend:Frontend}
}
export const cliPlugin=defineComponent({
  name:'interface.cli',revision:1,
  apply(ctx){
    ctx.provide('frontend',(args,terminal)=>withTerminal(terminal,()=>runCli(args)));
  },
});

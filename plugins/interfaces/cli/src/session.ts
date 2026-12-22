import {AsyncLocalStorage} from 'node:async_hooks';
import type {Terminal} from './ports.js';

const calls=new AsyncLocalStorage<Terminal>();
export function withTerminal<T>(terminal:Terminal,run:()=>T) {
  return calls.run(terminal,run);
}
export function terminal() {
  const current=calls.getStore();
  if(!current) throw new Error('Missing CLI invocation');
  return current;
}
export const requestHarness:Terminal['operations']['request']=(input,query)=>terminal().operations.request(input,query);

export function validateCommand(input:unknown):input is import('./contracts.js').OperationInput {
  return terminal().operations.validateRequest(input);
}

import type {RunContext} from '@wombat/runtime';
export interface QueryOptions extends Pick<RunContext,'progress'|'step'> {
  signal?: AbortSignal;
}

import type {RunContext} from '@wombat/runtime';
import type {Agent} from '@wombat/workspace';
export interface QueryOptions extends Pick<RunContext,'progress'|'step'> {
  signal?: AbortSignal;
  reflection?:{reply?:unknown};
  disallowHistory?:boolean;
  localScoringOnly?:boolean;
  currentProposalAgent?: Agent;
}

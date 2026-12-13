import type {ReflectionResult,RoleAttempt} from '@wombat/protocol/contracts';
import type {CallContext} from '@wombat/runtime';

type Suggestion=NonNullable<ReflectionResult['proposal']>;
export type Reflector=(context:CallContext,attempts:RoleAttempt[],input:{
  evidence:readonly {id:string;observation:string}[];
  feedback?:string;
  trace?:unknown;
  attribution:ReflectionResult['attribution'];
  alternatives:ReflectionResult['alternatives'];
},accept:(value:unknown)=>Suggestion|undefined)=>Promise<Suggestion|undefined>;

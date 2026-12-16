import type {ReflectionResult} from '@wombat/protocol/contracts';

export type ReflectionAdvice=NonNullable<ReflectionResult['proposal']>|{noEntry:string;edits?:ReflectionResult['edits']};
export type Reflector=(input:{
  evidence:readonly {id:string;observation:string}[];
  feedback?:string;
  exploration?:ReflectionResult['exploration'];
  edits?:string;
  trace?:unknown;
  assessments?:readonly {assessment:string;trace:{index:string}}[];
  attribution:ReflectionResult['attribution'];
  alternatives:ReflectionResult['alternatives'];
})=>string;

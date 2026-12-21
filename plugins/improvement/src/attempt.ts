import type {CallContext} from '@wombat/runtime';
import type {ExplorationResult} from '@wombat/protocol/contracts';

type Session=NonNullable<ExplorationResult['handoff']>['role'];
import type {Choice} from './services/batch-context.js';
type RevisionLabel=Readonly<{attempt:string;id:string;original?:boolean;metadata?:Readonly<Record<string,string>>}>;
type Observation=Readonly<{id:string;observation:string;layers?:string[];defect?:string;flaws?:string[];program?:string}>;

// Local labels name only completed attempts from the authorized evidence view.
// The method never receives the storage reader, native session or a write capability.
export type BatchView=Readonly<{
  tree?:{
    normalize(content:string,files:unknown):{skills:{path:string;name:string;description:string}[];files:{path:string;content:string}[]};
    changed?(path:string,content:string):boolean;
    unchanged(files:{path:string;content:string}[],labels:readonly string[]):boolean;
    target:string;
    editable?:readonly string[];
    instruction?:string;
  };
  standing?:boolean;
  current:string|null;
  parent?:string;
  materials:Readonly<object>;
  available:readonly RevisionLabel[];
  findings:readonly Observation[];
  failures:readonly Observation[];
  correction():readonly Observation[];
  task:Observation;
  uncertain:boolean;
  criteria:readonly string[];
  content(label:string):string|null;
  original:string|null;
  citations(keys:unknown):Choice['citations'];
}>;
export type AttemptDecision=Readonly<{
  action:string;
  reason:string;
  notes?:string[];
  parents:readonly string[];
  metadata?:Readonly<Record<string,string>>;
} & (
  | {kind:'skip'}
  | {kind:'original'}
  | {kind:'reuse';attempt:string}
  | {kind:'edit';edit:Pick<Choice,'evidence'|'citations'> & {content:string;files?:{path:string;content:string}[]}}
)>;
export type AttemptRequest=Readonly<{
  metadata?:Readonly<Record<string,string>>;
} & (
  | {gap:string}
  | {decision:AttemptDecision}
  | {data:object;decode(value:unknown):AttemptDecision|undefined;
     retryHint?:CallContext['retryHint'];fallback?():AttemptDecision}
)>;
export type AttemptBatch=Readonly<{
  role:string;
  session?:Session;
  reserve:number;
  prepare(view:BatchView):readonly AttemptRequest[];
}>;

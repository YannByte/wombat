import type {ExplorationResult,ExplorationBatch} from '@wombat/protocol/contracts';

type Session=NonNullable<ExplorationResult['handoff']>['role'];
type Budget=ExplorationResult['budget'];
import type {Choice} from './services/batch-context.js';
type Cursor=ExplorationBatch['cursor'];
type RevisionLabel=Readonly<{attempt:string;id:string;metadata?:Readonly<Record<string,string>>}>;
type Observation=Readonly<{id:string;observation:string}>;

// Local labels name only completed attempts from the authorized evidence view.
// The method never receives the storage reader, native session or a write capability.
export type BatchView=Readonly<{
  current:string|null;
  parent?:string;
  materials:Readonly<object>;
  available:readonly RevisionLabel[];
  findings:readonly Observation[];
  failures:readonly Observation[];
  correction:readonly Observation[];
  task:Observation;
  uncertain:boolean;
  criteria:readonly string[];
  content(label:string):string;
  original:string|null;
  citations(keys:unknown):Choice['citations'];
}>;
export type AttemptDecision=Readonly<{
  action:string;
  reason:string;
  parents:readonly string[];
  metadata?:Readonly<Record<string,string>>;
} & (
  | {kind:'skip'}
  | {kind:'original'}
  | {kind:'reuse';attempt:string}
  | {kind:'edit';edit:Pick<Choice,'evidence'|'citations'> & {content:string}}
)>;
export type AttemptRequest=Readonly<{
  metadata?:Readonly<Record<string,string>>;
} & (
  | {gap:string}
  | {decision:AttemptDecision}
  | {data:object;decode(value:unknown):AttemptDecision|undefined}
)>;
export type AttemptBatch=Readonly<{
  role:string;
  session?:Session;
  reserve:number;
  prepare(view:BatchView):readonly AttemptRequest[];
}>;
export interface TaskContext {
  readonly steps:number;
  readonly budget:Readonly<Budget>;
  sessionCost(role:Session):number;
  baseline(repetitions:number):Promise<void>;
  checkpoint():Readonly<{closed:boolean;cursor?:Cursor;origin?:string;completedSteps:number}>;
  dispatch(batch:AttemptBatch):Promise<void>;
  probe():Promise<Readonly<{verified:readonly string[];trialCost:number}>|undefined>;
  progress(steps:number):void;
  advance(next:{cursor?:Cursor;origin?:string;reason:string}):void;
}

export interface TaskPolicy {
  plan(input:Readonly<Budget>):{
    options?:Budget['options'];steps?:number;
    sessions:Session[];probeOnly:boolean;blind:boolean;deliveryRoles:string[];
  };
  instructions?(role:Session,data:object):string;
}

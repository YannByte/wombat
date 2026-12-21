import type {ExplorationBatch, ExplorationResult, ImprovementResult} from '@wombat/protocol/contracts';
import type {AttemptBatch} from './attempt.js';
import type {ImprovementPlan} from './services/improvement-plan.js';
import type {Reflector} from './ports/reflector.js';

export type RevisionRef = Readonly<ImprovementResult['candidates'][number]>;
export type TrialRef = Readonly<NonNullable<ImprovementResult['attempts'][number]['evidence']>>;
export type FindingRef = Extract<ImprovementResult['source'], {findingId:string}>;
export type FeedbackRef =
  | {kind:'finding'; ref:FindingRef}
  | {kind:'correction'; ref:{path:string; line?:number}}
  | {kind:'execution'; ref:{taskId:string}}
  | {kind:'evaluation'; ref:ExplorationResult['baseline']}
  | {kind:'artifact'; ref:{caseId:string; revision:string; path:string; sha256:string}};

export type MethodOptions = NonNullable<ImprovementPlan['budget']['options']>;
export type MethodState = NonNullable<ExplorationBatch['cursor']>;
export type Capability = ImprovementPlan['capabilities'][number];

export interface ImprovementRequest {
  readonly workspace:string;
  readonly target:string;
  // Planning costs exclude retries. The owner still reserves each actual call.
  readonly costs?:{pair:number;currentRoles:readonly string[];currentByDefault:boolean};
  readonly goal:{description:string; preserve:string};
  readonly scope:{editable:readonly string[]};
  readonly feedback:readonly FeedbackRef[];
  readonly lessons:readonly ImprovementResult['lessons'][number][];
  readonly verification:ImprovementPlan['verification'];
  readonly budget:{maxSessions:number;timeoutMs:number;steps?:number};
}

export interface ImprovementRequirements<Options=MethodOptions> {
  capabilities:Capability[];
  roles:string[];
  estimate:{sessions:number};
  preview?:ImprovementPlan['preview'];
  verification:ImprovementRequest['verification'];
  options?:Options;
  steps?:number;
  deliveryRoles:string[];
  probeOnly:boolean;
  blind:boolean;
}

export type Attempt=Readonly<{
  attemptId:string;
  revision?:RevisionRef;
  evidence?:TrialRef;
  reusedFrom?:string;
  recheckId?:string;
  rechecks?:ImprovementResult['attempts'][number]['rechecks'];
  role:string;
  metadata?:Readonly<Record<string,string>>;
  parents?:readonly RevisionRef[];
  reason:string;
}>;

export interface ImprovementContext<State=MethodState,Options=MethodOptions> {
  readonly exploration:ImprovementRequest & {readonly id:string;readonly options:Readonly<Options>};
  readonly signal:AbortSignal;
  readonly budget:{remaining():{sessions:number;timeMs:number}};
  readonly evidence:{
    list():readonly FeedbackRef[];
    history():readonly Attempt[];
  };
  // Each slot is one attempt. The owner journals accepted decisions before
  // registering edits, and reuses their operation IDs after interruption.
  readonly attempts:{progress(completed:number):void};
  readonly revisions:{
    register(batch:AttemptBatch | {finding:FindingRef}):Promise<void>;
  };
  readonly checks?:{
    inspect(ref:FindingRef):boolean;
    recheck(attemptId:string,ref?:FindingRef):boolean;
  };
  readonly agents?:{
    sessionCost(role:string):number;
    invoke(batch:AttemptBatch):Promise<void>;
  };
  readonly evaluation?:{
    baseline(repetitions:number):Promise<void>;
    probe():Promise<{verified:readonly string[];trialCost:number}|undefined>;
  };
  readonly checkpoint:{
    load():Readonly<{closed:boolean;cursor?:State;origin?:string;completedSteps:number}>;
    save(next:{cursor?:State;origin?:string;reason:string}):void;
  };
}

export type ImprovementDecision =
  | {kind:'no_change'}
  | {kind:'review';attempt:string}
  | {kind:'verify';attempt:string}
  | {kind:'select';deliveries:readonly TrialRef[]};

export interface ImprovementOutcome {
  readonly candidates:readonly string[];
  readonly decision:ImprovementDecision;
  readonly gaps:readonly string[];
  readonly reason:string;
}

// Method options and checkpoints are interpreted only by the bound plugin.
// No provider, writable storage or adoption authority crosses this boundary.
export interface Improver<Options=MethodOptions, State=MethodState> {
  readonly id:string;
  readonly revision:string;
  selectFiles?(input:{goal:string;entry:string;subjects:readonly string[];
    assets:readonly {path:string;components:readonly string[]}[]}):{path:string;reason:string}[];
  readonly reflection?:Reflector;
  deliveryInstructions?(poolSize:number):string;
  // Optional built-in prefixes fixed before any task data is available.
  readonly instructionPrefixes?:readonly string[];
  instructions?(role:string,data:object):string;
  plan(request:ImprovementRequest,options:Options):ImprovementRequirements<Options>;
  improve(context:ImprovementContext<State,Options>):ImprovementOutcome|Promise<ImprovementOutcome>;
}

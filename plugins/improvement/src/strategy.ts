import type {ExplorationResult} from '@wombat/protocol/contracts';

type Direction=ExplorationResult['budget']['directions'][number];
type Proposal=Readonly<{
  direction:Direction;
  method:'create'|'refine'|'simplify';
  start?:Readonly<{changeId:string;revision:string}>;
  evidence:readonly string[];
}>;
type ProposalBatch=Readonly<{
  goal:string;
  available:readonly Proposal[];
  history:readonly Readonly<{direction:string;revision:string;eligible:boolean;reason?:string}>[];
  repairing:boolean;
  remainingSessions:number;
  remainingRounds:number;
  round:number;
}>;

type Batch = {
  goal:string;
  completed:number;
  verified:readonly string[];
  repairable:boolean;
  eligible:boolean;
  remainingRounds:number;
  sessions:number;
  repairCost:number;
  composeCost:number;
};
type Suggestion =
  | {kind:'stop'|'repair';reason:string}
  | {kind:'compose';parents:readonly [string,string];reason:string};

export interface Strategy {
  batch(input:ProposalBatch):readonly Proposal[];
  next(state:Readonly<Batch>):Suggestion;
}

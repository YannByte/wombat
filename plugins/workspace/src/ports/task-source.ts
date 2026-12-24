import type {Agent} from '../domain/workspace-inventory.js';


// An explicit, agent-owned record reference. No current-session inference or history search.
export interface TaskSource {
  readonly history?: HistorySource;
  resolve(project:string, reference:string, signal:AbortSignal):Promise<{
    project:string;
    agent:Agent;
    reference:string;
    prompt:string;
    trace:Uint8Array;
    gaps:readonly string[];
  }>;
}

// Native adapters supply only observations. These fields do not authorize execution.
export interface Observation {
  location:string;
  phase:'request'|'start'|'result'|'response'|'context'|'submission'|'update'|'model';
  call?:string;
  thread?:string;
  step?:string;
  name?:string;
  command?:string;
  directory?:string;
  time?:number;
  exit?:number;
  // Only adapter-projected facts. The local identifier never enters model inputs.
  diagnostic?:{summary:string;identity?:string;packageName?:string;skillImporter?:boolean};
  nested?:boolean;
  terminal?:'timeout'|'cancelled'|'blocked';
  transport?:'success'|'failure';
  durationMs?:number;
  tokens?:number;
  usageRef?:string;
  component?:string;
  eventType?:string;
  governance?:boolean;
  acknowledgement?:boolean;
  verdict?:'pass'|'fail'|'unconfirmed';
  criterion?:string;
  text?:string;
  output?:string;
  request?:{context?:string;message?:string;summary?:string};
  effect?:{target:string;before?:string;after?:string;status:'observed'|'none'|'unknown';scope:string};
  links?:{from:string;family:'control-flow'|'artifact-state'|'data-and-context-flow';basis:string}[];
  anchor?:{asset:string;version:string;location:string;role:'declared'|'discovered'|'loaded'|'used';mechanism?:string;effect?:'suite_not_started';layers:string[]};
}
export interface ExecutionRecord {
  id:string;
  version:string;
  reference:string;
  goal:string;
  taskId?:string;
  turnTokens?:number;
  conditions?:string;
  trial?:boolean;
  ended?:number;
  outcome:'completed'|'aborted'|'unknown';
  events:Observation[];
  gaps:string[];
}
interface HistoryBatch {
  records:ExecutionRecord[];
  excluded:Record<string,number>;
  unavailable?:boolean;
}
export interface HistorySource {
  readonly supportsWindow:boolean;
  selected(project:string,reference:string,signal:AbortSignal):Promise<HistoryBatch>;
  window(project:string,from:number,until:number,signal:AbortSignal):Promise<HistoryBatch>;
}

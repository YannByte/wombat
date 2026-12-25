import {CoreError,type AgentId} from './contracts.js';
import type {EnvironmentPreview,SessionEnvironment} from './environment.js';
import type {Probe} from './storage.js';
import {digest} from './services/paths.js';

// Agent plugins own native failure codes. Consumers only distinguish a
// blocked preflight from cancellation or an unexpected programming error.
export function bindingGap(error:unknown,signal?:AbortSignal):string {
  if (signal?.aborted) throw new CoreError('CANCELLED','Agent selection was cancelled.');
  if (error instanceof Error && (error.name==='AbortError'||error.name==='TimeoutError')) return 'AGENT_TIMEOUT';
  if (error instanceof CoreError && !['CANCELLED','INVALID_ARGUMENT','INVALID_RECORD','WORKSPACE_BUSY','CHANGE_CONFLICT'].includes(error.code))
    return error.code;
  throw error;
}

export type ModelSettings={effort?:string;speed?:'fast'};
export type SessionUsage={status:'observed'|'unavailable';input?:number;cached?:number;output?:number;reasoning?:number;total?:number};
export type NativeSkill={name:string;path:string;enabled:boolean};
export interface SkillDiscovery {
  prepare(home:string):void;
  version(home:string,cwd:string,signal:AbortSignal):Promise<string>;
  list(home:string,cwd:string,signal:AbortSignal):Promise<{skills:NativeSkill[];parseErrors:boolean}>;
}

export type SessionBinding = { binary: string; version: string; isolation: string; effectiveScope?: string; userFiles?: {path:string;sha256:string}[] };
export type NativeCommand = { itemId: string; commandSha256: string; phase: 'started' | 'finished'; exitCode?: number };
// Names on disk are assigned by Wombat. Source paths are data in index.json only.
export type ReviewFiles = Record<string,string>;
export type SessionDocument = { name:string; kind:'input'|'output'; base64:string; view?:string };

export type SessionTraceEvent={
  itemId:string;
  phase:'started'|'finished';
  kind:'command'|'fileChange';
  commandSha256?:string;
  tool?:string;
  exitCode?:number;
  path?:string;
  durationMs?:number;
};

export type SessionComponent={path:string;text:string;sha256:string};
export type TransportFailure='MODEL_CONNECTION_FAILED'|'MODEL_STREAM_DISCONNECTED';
export interface SessionTurn {
  transportFailure?:TransportFailure;
  componentRuns?:{path:string;sha256:string;event:string;id:string}[];
  instructionSources?:{path:string;sha256:string}[];
  actual?:{agent:AgentId;model:string;effort?:string;serviceTier?:string};
  status: 'completed' | 'failed' | 'aborted' | 'interrupted';
  threadId?: string;
  turnId?: string;
  reason?: string;
  usage?: SessionUsage;
  events?: SessionTraceEvent[];
  details?: {
    commands: {itemId:string;command:string;output:string}[];
    documents?: SessionDocument[];
    timeline?: unknown[];
  };
  traceComplete: boolean;
  commands: NativeCommand[];
  response?:string;
  reads?:{itemId:string;path:string;sha256:string}[];
  observationComplete?:boolean;
}

export type SessionOptions = {
  model:string;
  settings:ModelSettings;
  signal:AbortSignal;
} & (
  | {access:'workspace-write';binding:SessionBinding;environment:SessionEnvironment;components?:readonly SessionComponent[]}
  | {access:'read-only';home:string;cwd:string;binding:SessionBinding;files?:ReviewFiles;instructionPrefix?:string}
  | {access:'workspace-read';home:string;cwd:string}
);

export type SessionMessage={text:string;skill?:Pick<NativeSkill,'name'|'path'>};
export type SessionEvent={threadId:string;turnId:string;itemId:string;kind:string;phase:'started'|'finished'};
export interface Session {
  // Only advertise this when send keeps one thread and reports thread totals.
  readonly cumulativeTurns?:boolean;
  send(message:SessionMessage):Promise<SessionTurn>;
  events():AsyncIterable<SessionEvent>;
  cancel():Promise<void>;
  close():Promise<void>;
}

export interface AgentSessions {
  session(agent:AgentId):SessionProvider|undefined;
  discovery(agent:AgentId):SkillDiscovery|undefined;
}

export interface SessionBinder {
  bind(home:string,cwd:string,model:string,signal:AbortSignal,settings?:ModelSettings,environment?:EnvironmentPreview):Promise<SessionBinding>;
}

export interface SkillSessions extends Pick<AgentSessions,'discovery'> {
  session(agent:AgentId):{open(options:Omit<Extract<SessionOptions,{access:'workspace-read'}>,'access'>):Promise<Session>}|undefined;
}

// Planning can check isolation without opening a writable session.
export interface SessionChecks {
  binding(id:AgentId):SessionBinder|undefined;
  canProbeSkill(id:AgentId):boolean;
}

export interface SessionProvider {
  readonly delegatesCommands?:boolean;
  readonly reviewFiles?:boolean;
  readonly bundleReview?:boolean;
  readonly separateInstructions?:boolean;
  bind(access:'read-only'|'workspace-write',...args:Parameters<SessionBinder['bind']>):Promise<SessionBinding>;
  open(options:SessionOptions):Promise<Session>;
}

// A role cannot request a writable session, even through a dynamically supplied options object.
export type ReadSessions=Pick<SessionProvider,'reviewFiles'|'bundleReview'|'separateInstructions'> & {
  open(options:Omit<Extract<SessionOptions,{access:'read-only'}>,'access'>):Promise<Session>;
};
export type ReadProvider=ReadSessions & SessionBinder;
export function readSessions(provider:SessionProvider):ReadProvider {
  return {
    ...provider.separateInstructions?{separateInstructions:true}:{},reviewFiles:provider.reviewFiles,bundleReview:provider.bundleReview,bind:provider.bind.bind(provider,'read-only'),
    open(options) {
      const {binary,version,isolation}=options.binding;
      return provider.open({...options,binding:{binary,version,isolation},access:'read-only'});
    },
  };
}

export type ReadAgent=(id:AgentId)=>ReadProvider|undefined;

// A consumer can send text and authorized files. The binding, model, directory and permissions stay fixed.
export function readTurn(probe:Probe,provider:ReadSessions,binding:SessionBinding,
    {model,effort,speed}:ModelSettings & {model:string}) {
  const {binary,version,isolation}=binding;
  return {
    ...provider.separateInstructions?{separateInstructions:true}:{},reviewFiles:provider.reviewFiles,
    bundleReview:provider.bundleReview,
    send(text:string,signal:AbortSignal,files?:ReviewFiles,instructionPrefix?:string,
        next?:(answer:SessionTurn)=>string|undefined,dispatch?:(bytes:number)=>void) {
      return probe(async(home,cwd)=>{
        signal.throwIfAborted();
        const session=await provider.open({home,cwd,model,settings:{effort,speed},binding:{binary,version,isolation},signal,files,instructionPrefix});
        try {
          signal.throwIfAborted();
          dispatch?.(Buffer.byteLength(text));
          let answer=await session.send({text});
          for(let turns=1;next&&answer.status==='completed'&&!signal.aborted;turns++){
            const message=next(answer);
            if(!message)break;
            if(!session.cumulativeTurns)return {...answer,status:'failed' as const,reason:'CAPABILITY_UNAVAILABLE'};
            if(turns>=20||Buffer.byteLength(message)>128*1024)
              return {...answer,status:'failed' as const,reason:'ROLE_INPUT_LIMIT'};
            signal.throwIfAborted();
            dispatch?.(Buffer.byteLength(message));
            answer=await session.send({text:message});
          }
          return answer;
        }
        finally { await session.close(); }
      });
    },
  };
}

export async function bindReadSession(probe:Probe,provider:ReadProvider|undefined,
    profile:import('./agent.js').AgentSelection,signal?:AbortSignal) {
  if (!provider) throw new CoreError('CAPABILITY_UNAVAILABLE','The requested read-only agent is unavailable.');
  const deadline=AbortSignal.timeout(15000);
  const binding=await probe((home,workspace)=>provider.bind(home,workspace,profile.model,
    signal?AbortSignal.any([deadline,signal]):deadline,{effort:profile.effort,speed:profile.speed}));
  const {version,isolation}=binding;
  return {agent:profile.agent,session:readTurn(probe,provider,binding,profile),binding:{version,isolation},
    fingerprint:digest(JSON.stringify([profile.agent,version,isolation,profile.model,profile.effort,profile.speed,!!provider.reviewFiles,!!provider.bundleReview,!!provider.separateInstructions]))};
}

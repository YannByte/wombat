import type {Files,Hook,Agent,Scope,Source,StaticAgentProfile,ImportResolver,NativeFact,TaskSource} from '@wombat/workspace';
import type {SkillDiscovery,SessionProvider} from '@wombat/runtime';

export interface Surface extends StaticAgentProfile {
  instructionTarget:string;
  firstInstruction?:boolean;
  projectRoots?:boolean;
  requireFolderName?:boolean;
  observations?:boolean;
  matches?(files:Files,project:string,version?:string):boolean;
  imports?:ImportResolver;
  bundle?(files:Files,project:string,manifest:Source,data:unknown):NativeFact[];
  personalTarget?(path:string):string|undefined;
  conflict?(target:string,others:ReadonlySet<string>):boolean;
  hookTarget(command:string,scope:Scope,event:string):Hook['target'];
}

export interface AgentCapabilities {
  id:Agent;
  surface:Surface;
  source?:TaskSource;
  version?(home:string,cwd:string,signal:AbortSignal):Promise<string>;
  models?(home:string,cwd:string,signal:AbortSignal):Promise<import('@wombat/protocol/contracts').ModelList['models']>;
  readOnly?:import('@wombat/runtime').ReadProvider;
  sessions?:SessionProvider;
  skill?:SkillDiscovery;
}

import type {Files,Hook,Host,Scope,Source,StaticHostProfile,ImportResolver,NativeFact,TaskSource} from '@wombat/workspace';
import type {SkillDiscovery,SessionProvider} from '@wombat/runtime';

export interface Surface extends StaticHostProfile {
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

export interface HostCapabilities {
  id:Host;
  surface:Surface;
  source?:TaskSource;
  sessions?:SessionProvider;
  skill?:SkillDiscovery;
}

import type { Files, Agent, Scope, Source, NativeFact } from '../domain/workspace-inventory.js';

export type SkillRoot = {agent:Agent;path:string;status:'scanned'|'absent'|'partial'|'unconfirmed'};

export interface SkillDiscoveryResult {
  facts:NativeFact[];
  sources:Source[];
  roots:SkillRoot[];
  overrides?:readonly (readonly [winner:string, shadowed:string])[];
  invocation?:ReadonlyMap<string,{userInvocable:boolean;modelInvocable:boolean}>;
  ignored?:ReadonlyMap<string,string>;
  gaps?:readonly string[];
}

// Structured paths are dependency inputs. Display evidence is never parsed back into a path.
export type ImportFact=NativeFact & {from:string;target?:Source;locator:string};
export type ImportResolver=(files:Files,project:string,roots:Source[])=>{facts:ImportFact[];sources:Source[]};

export interface StaticAgentAdapter {
  readonly instructionTarget:string;
  readonly skillDirectories:readonly [string, ...string[]];
  readonly surface:string;
  matchesLayout(target:string):boolean;
  skillConflict(target:string,otherPaths:ReadonlySet<string>):boolean;
  readonly supportsOverlay:boolean;
  personalTarget?(path:string):string|undefined;
  skills(files:Files,scope:Scope):SkillDiscoveryResult;
}

export interface WorkspaceAgentProvider {
  readonly id:Agent;
  readonly static:StaticAgentAdapter;
  readonly source?:import('./task-source.js').TaskSource;
}

export interface StaticWorkspaceAgent {
  instructionTarget(agent:Agent):string;
  matchesLayout(agent:Agent,target:string):boolean;
  skillConflict(agent:Agent,target:string,otherPaths:ReadonlySet<string>):boolean;
  supportsOverlay(agent:Agent):boolean;
  personalTarget(agent:Agent,path:string):string|undefined;
  surface(agent: Agent): string;
  directories(agent: Agent): readonly string[];
  skills(files: Files, scope: Scope): SkillDiscoveryResult;
}

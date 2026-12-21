import type { CheckResult } from '@wombat/protocol/contracts';
import type { Files, Agent, Scope, Source, NativeFact } from '../domain/workspace-inventory.js';

export type AgentConfiguration = { value: Record<string, unknown>; source: Source; invalid?: string };
export type Hook = { source: Source; name: string; offset: number; command?: string;
  foreignProjectVariable?:{name:string;provider:string;host:string};
  target:{command:string;knownCwd:boolean;cwd:string}; valid: boolean; supported: boolean };
export type SkillRoot = NonNullable<CheckResult['coverage']>['skillRoots'][number];

export type TaskObservation = {evidence:import('@wombat/protocol/contracts').Evidence[]} & (
  | {kind:'hook'; name:string; declared:boolean; status?:'active'|'unregistered'|'disabled'|'untrusted'}
  | {kind:'policy'; operation:string; decision?:'allow'|'deny'|'ask'}
);
export interface InstructionDiscovery {
  instructions:Source[];
  observed:Source[];
  equivalent:ReadonlyMap<string,string>;
  dependencies:Source[];
  truncated:ReadonlySet<string>;
  omitted?:ReadonlySet<string>;
  shadowedBy?:ReadonlyMap<string,string>;
  reasons?:ReadonlyMap<string,string>;
  gaps?:readonly string[];
  uncertain:boolean;
}
export interface SkillDiscoveryResult {
  facts:NativeFact[];
  sources:Source[];
  roots:SkillRoot[];
  overrides?:readonly (readonly [winner:string, shadowed:string])[];
  invocation?:ReadonlyMap<string,{userInvocable:boolean;modelInvocable:boolean}>;
  ignored?:ReadonlyMap<string,string>;
  gaps?:readonly string[];
}
export type AgentTask = {hook?:string; operations:readonly string[]};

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
  matches?(files:Files,project:string,version?:string):boolean;
  bundle?(files:Files,scope:Scope,manifest:Source):NativeFact[];
  configuration(files:Files,scope:Scope):{records:AgentConfiguration[];facts:NativeFact[];hooks:Hook[]};
  instructions(files:Files,scope:Scope,configuration:ReturnType<StaticAgentAdapter['configuration']>):InstructionDiscovery;
  imports?:ImportResolver;
  skills(files:Files,scope:Scope,sourceRoots:string[]):SkillDiscoveryResult;
  observe(files:Files,scope:Scope,hooks:Hook[],configuration:AgentConfiguration[],task:AgentTask,selected?:string):TaskObservation[];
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
  defaultAgent(files:Files,project:string,versions:Partial<Record<Agent,string>>):Agent;
  bundle(files:Files,scope:Scope,manifest:Source):NativeFact[];
  configuration(files: Files, scope: Scope): { records: AgentConfiguration[]; facts: NativeFact[]; hooks: Hook[] };
  instructions(files: Files, scope: Scope, configuration: ReturnType<StaticWorkspaceAgent['configuration']>): InstructionDiscovery;
  imports(agent:Agent):ImportResolver|undefined;
  skills(files: Files, scope: Scope, sourceRoots: string[]): SkillDiscoveryResult;
  observe(files: Files, scope: Scope, hooks: Hook[], configuration: AgentConfiguration[], task: AgentTask, selected?: string): TaskObservation[];
}

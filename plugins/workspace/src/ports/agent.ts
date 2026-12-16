import type { CheckResult } from '@wombat/protocol/contracts';
import type { Files, Agent, Scope, Source, NativeFact } from '../domain/workspace-inventory.js';

export type AgentConfiguration = { value: Record<string, unknown>; source: Source; invalid?: string };
export type Hook = { source: Source; name: string; offset: number; command?: string; target:{command:string;knownCwd:boolean;cwd:string}; valid: boolean; supported: boolean };
export type SkillRoot = NonNullable<CheckResult['coverage']>['skillRoots'][number];
export interface StaticAgentProfile {
  skillDirectories: readonly [string, ...string[]];
  instructionFiles: readonly string[];
  supportedVersion?: RegExp;
  configuration?: {
    files: readonly string[];
    fields: Readonly<Record<string, 'string' | 'number' | 'object' | 'array' | 'boolean'>>;
    hookEvents: ReadonlySet<string>;
    extraHook: 'http' | 'mcp_tool';
  };
}

export type TaskObservation = {evidence:import('@wombat/protocol/contracts').Evidence[]} & (
  | {kind:'hook'; name:string; declared:boolean; status?:'active'|'unregistered'|'disabled'|'untrusted'}
  | {kind:'policy'; operation:string; decision?:'allow'|'deny'|'ask'}
);
export interface InstructionDiscovery {
  instructions:Source[]; observed:Source[]; equivalent:ReadonlyMap<string,string>;
  dependencies:Source[]; truncated:ReadonlySet<string>; uncertain:boolean;
}
type AgentTask = {hook?:string; operations:readonly string[]};

// Structured paths are dependency inputs. Display evidence is never parsed back into a path.
export type ImportFact=NativeFact & {from:string;target?:Source;locator:string};
export type ImportResolver=(files:Files,project:string,roots:Source[])=>{facts:ImportFact[];sources:Source[]};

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
  supportsRules(scope: Scope): boolean;
  configuration(files: Files, scope: Scope): { records: AgentConfiguration[]; facts: NativeFact[]; hooks: Hook[] };
  instructions(files: Files, scope: Scope, configuration: ReturnType<StaticWorkspaceAgent['configuration']>): InstructionDiscovery;
  imports(agent:Agent):ImportResolver|undefined;
  skills(files: Files, scope: Scope, sourceRoots: string[]): { facts: NativeFact[]; sources: Source[]; roots: SkillRoot[] };
  observe(files: Files, scope: Scope, hooks: Hook[], configuration: AgentConfiguration[], task: AgentTask, selected?: string): TaskObservation[];
}

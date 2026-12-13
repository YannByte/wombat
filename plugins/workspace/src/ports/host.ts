import type { CheckResult } from '@wombat/protocol/contracts';
import type { Files, Host, Scope, Source, NativeFact } from '../domain/workspace-inventory.js';

export type HostConfiguration = { value: Record<string, unknown>; source: Source; invalid?: string };
export type Hook = { source: Source; name: string; offset: number; command?: string; target:{command:string;knownCwd:boolean;cwd:string}; valid: boolean; supported: boolean };
export type SkillRoot = NonNullable<CheckResult['coverage']>['skillRoots'][number];
export interface StaticHostProfile {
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
  truncated:ReadonlySet<string>; uncertain:boolean;
}
type HostTask = {hook?:string; operations:readonly string[]};

// Structured paths are dependency inputs. Display evidence is never parsed back into a path.
export type ImportFact=NativeFact & {from:string;target?:Source;locator:string};
export type ImportResolver=(files:Files,project:string,roots:Source[])=>{facts:ImportFact[];sources:Source[]};

export interface StaticWorkspaceHost {
  instructionTarget(host:Host):string;
  matchesLayout(host:Host,target:string):boolean;
  skillConflict(host:Host,target:string,otherPaths:ReadonlySet<string>):boolean;
  supportsOverlay(host:Host):boolean;
  personalTarget(host:Host,path:string):string|undefined;
  surface(host: Host): string;
  directories(host: Host): readonly string[];
  defaultHost(files:Files,project:string,versions:Partial<Record<Host,string>>):Host;
  bundle(files:Files,scope:Scope,manifest:Source):NativeFact[];
  supportsRules(scope: Scope): boolean;
  configuration(files: Files, scope: Scope): { records: HostConfiguration[]; facts: NativeFact[]; hooks: Hook[] };
  instructions(files: Files, scope: Scope, configuration: ReturnType<StaticWorkspaceHost['configuration']>): InstructionDiscovery;
  imports(host:Host):ImportResolver|undefined;
  skills(files: Files, scope: Scope, sourceRoots: string[]): { facts: NativeFact[]; sources: Source[]; roots: SkillRoot[] };
  observe(files: Files, scope: Scope, hooks: Hook[], configuration: HostConfiguration[], task: HostTask, selected?: string): TaskObservation[];
}

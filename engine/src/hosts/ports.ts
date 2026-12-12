import type {Usage} from '../infra/trial-usage.js';
import type { CheckResult, SkillCaseResult } from '@wombat/protocol';
import type { Files, Host, Scope, Source, Subject } from '../infra/workspace-inventory.js';

export type HostConfiguration = { value: Record<string, unknown>; source: Source; invalid?: string };
export type Hook = { source: Source; name: string; offset: number; command?: string; valid: boolean; supported: boolean };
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

type HostTask = { hook?: string; requiredOperation?: string; permissionLimit?: string };

export interface StaticWorkspaceHost {
  directories(host: Host): readonly string[];
  declaresDsh(manifest: unknown): boolean;
  checkDshBundle(files: Files, project: string, manifest: Source, data: unknown): Subject[];
  supportsRules(scope: Scope): boolean;
  configuration(files: Files, scope: Scope): { records: HostConfiguration[]; subjects: Subject[]; hooks: Hook[] };
  instructions(files: Files, scope: Scope, required: string[], configuration: ReturnType<StaticWorkspaceHost['configuration']>):
    { subjects: Subject[]; instructions: Source[] };
  imports(files: Files, scope: Scope, roots: Source[]): { subjects: Subject[]; sources: Source[] };
  skills(files: Files, scope: Scope, sourceRoots: string[]): { subjects: Subject[]; sources: Source[]; roots: SkillRoot[] };
  observe(files: Files, scope: Scope, hooks: Hook[], configuration: HostConfiguration[], task: HostTask, selected?: string): Subject[];
}

export type SkillProbeCase = { prompt: string; kind: 'positive' | 'negative' | 'explicit' };
export type NativeSkill = { name: string; path: string; enabled: boolean };
export type SkillObservation = Omit<SkillCaseResult, 'outcome'>;

export interface SkillEvaluationHost {
  prepare(home: string): void;
  version(home: string, cwd: string, signal: AbortSignal): Promise<string>;
  list(home: string, cwd: string, signal: AbortSignal): Promise<{ skills: NativeSkill[]; parseErrors: boolean }>;
  observe(home: string, cwd: string, model: string, skill: NativeSkill | undefined, contents: string | null,
    task: SkillProbeCase, signal: AbortSignal): Promise<SkillObservation>;
}

export type TaskHostBinding = { binary: string; version: string; isolation: string; effectiveScope?: string; userFiles?: {path:string;sha256:string}[] };
export type NativeCommand = { itemId: string; commandSha256: string; phase: 'started' | 'finished'; exitCode?: number };
export interface TaskExecution {
  status: 'completed' | 'failed' | 'aborted' | 'interrupted';
  threadId?: string;
  turnId?: string;
  reason?: string;
  usage?: Usage;
  traceComplete: boolean;
  commands: NativeCommand[];
}

export interface TaskEvaluationHost {
  acceptsInput?(prompt: string, files: readonly { path: string; bytes: Buffer }[]): boolean;
  prepare(home: string): void;
  advise(home: string, cwd: string, model: string, binding: TaskHostBinding, prompt: string, signal: AbortSignal): Promise<{text:string;usage:Usage}>;
  bind(home: string, cwd: string, model: string, signal: AbortSignal): Promise<TaskHostBinding>;
  execute(home: string, cwd: string, model: string, binding: TaskHostBinding, prompt: string, signal: AbortSignal): Promise<TaskExecution>;
}

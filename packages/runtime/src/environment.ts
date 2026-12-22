// Portable comparison facts only. Paths and callable capabilities never enter a Plan.
export type EnvironmentBinding = {
  provider: string;
  revision: number;
  platform: string;
  arch: string;
  tools: {name:string;sha256:string;version:string}[];
  isolation: string;
  permissions: {network:'none';write:'trial-only'};
  fingerprint: string;
};

export type CommandExecution = (cwd:string, command:string, signal:AbortSignal,
  output:(channel:'stdout'|'stderr', bytes:Uint8Array)=>void, stdin?:Uint8Array)=>Promise<number>;

export type EnvironmentPreview = {
  // Portable facts for reusing an equivalent capability check within this request.
  fingerprint?:string;
  tools?: {dir:string;read:string[]};
  permissions: EnvironmentBinding['permissions'];
  delegated: boolean;
};

export type SessionEnvironment = EnvironmentPreview & {
  home:string;
  cwd:string;
  tmp:string;
  exec?:CommandExecution;
  isolateCommand?:(command:string)=>string;
};

export type EnvironmentLocation = {parent:string;home:string;workspace:string};
export type ToolRequirement = {name:string;source:string};

export interface EnvironmentCheck {
  bind(context:{home:string;cwd:string;project:string;signal:AbortSignal;requirements:ToolRequirement[]}):
    Promise<{binding:EnvironmentBinding;preview:EnvironmentPreview}>;
}

export interface TrialEnvironment {
  fingerprint:string;
  session:SessionEnvironment;
  release():void;
  // Only the trial runner can derive reviewer views from frozen inputs.
  views(inputs:readonly {path:string;bytes:Uint8Array}[]):Promise<ReadonlyMap<string,string>>;
  read(path:string):Uint8Array;
  write(path:string,bytes:Uint8Array|string,mode:'input'|'executable'|'overlay'):void;
}

export interface EnvironmentProvider extends EnvironmentCheck {
  prepare(binding:EnvironmentBinding,context:{location:EnvironmentLocation;signal:AbortSignal;project:string}):Promise<TrialEnvironment>;
}

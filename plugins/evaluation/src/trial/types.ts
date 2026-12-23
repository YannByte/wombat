import type {SnapshotInput,Agent} from '@wombat/workspace';
import type {EvaluationArtifact,EvaluationTrial} from '../contracts.js';
import type {TaskExecution} from '../ports/execution.js';
import type {RunContext,ModelSettings,SessionBinding,SessionTurn,SessionComponent} from '@wombat/runtime';

export type ExecutionSpec=Readonly<{
  agent:Agent;
  model:string;
  settings:ModelSettings;
  binding:SessionBinding;
  task:{directory?:string;prompt:string;inputs:readonly SnapshotInput[];outputs:readonly string[]};
  harness:{target:string;text:string|null;components?:readonly SessionComponent[]};
  environment:{binding:import('@wombat/runtime').EnvironmentBinding;project:string;reviewInputs:boolean;overlay:readonly {path:string;target:string;text:string;sha256:string}[];timeoutMs:number};
}>;

// The caller scopes storage to a single execution. No plan, judge or workspace write port.
export interface ExecutionContext extends RunContext {
  location:{parent:string;home:string;workspace:string};
  capture(name:string,partial:boolean):EvaluationArtifact;
  seal(turn:SessionTurn,environmentSha256?:string,inputViews?:ReadonlyMap<string,string>):NonNullable<EvaluationTrial['trace']>;
}

export type ExecutionResult=TaskExecution & {
  submittedSha256?:string;
  response?:string;
  trace:NonNullable<EvaluationTrial['trace']>;
  artifacts:EvaluationArtifact[];
  durationMs:number;
};

export type TrialRunner=(spec:ExecutionSpec,context:ExecutionContext)=>Promise<ExecutionResult>;

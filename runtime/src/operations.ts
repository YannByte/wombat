import { CoreError } from '@wombat/protocol/shared';

const invalid = (reason: string) => new CoreError('INVALID_ARGUMENT', reason);

const effects = ['read','model','execute','asset','write','export'] as const;
export type Effect = typeof effects[number];
export interface Operation {
  name: string;
  description: string;
  input: string;
  output: string;
  effects: Effect[];
}
export type Catalog<A extends string=string> = Record<A, Operation>;
export type Result<T> = {
  status: 'completed' | 'in_progress' | 'waiting' | 'failed';
  summary: string;
  data?: T;
  next?: { operation: string; id?:string; continueToken?: string };
};
export type ApprovalScope=Readonly<{
  project:string; operation:string; details:object; effects:readonly Effect[];
}>;
export type Authorize=(scope:ApprovalScope,expectedId?:string)=>string;
type ApprovalPolicy={reusable?:boolean;continues?:readonly Operation[]};
export type ApprovalProvider=(operation:Operation,fingerprint:string,policy?:ApprovalPolicy)=>Authorize;

// Continuations must use an existing decision, and both declarations must
// permit the requested effects. Only the owning plugin knows the run lineage.
export function approvalProvider(record:(scope:ApprovalScope & {assembly:string},expectedId:string|undefined,
    consume:boolean)=>string):ApprovalProvider {
  return (operation,assembly,policy)=>(scope,expectedId)=>{
    if (policy?.continues) {
      checkEffects(operation,operation.name,scope.effects);
      const original=policy.continues.find(item=>item.name===scope.operation);
      if (!original || !expectedId) throw invalid('Missing authorization for the original operation.');
      checkEffects(original,scope.operation,scope.effects);
    } else checkEffects(operation,scope.operation,scope.effects);
    return record({...scope,assembly},expectedId,!policy?.reusable);
  };
}
export type RunContext=Readonly<{
  signal:AbortSignal;
  // Absolute monotonic time, local to this process.
  deadline:number;
  budget?:{reserveSession():void};
  progress?:(message:string)=>void;
  step?:import('./step.js').StepWindow;
}>;
export type ExecutionScope=<T>(run:RunContext,work:(child:RunContext)=>Promise<T>,release?:()=>void)=>Promise<T>;

export function checkEffects(operation:Operation, name:string, effects:readonly Effect[]) {
  if (operation.name!==name || !effects.length || effects.some(effect=>!operation.effects.includes(effect)))
    throw invalid('The requested effect is outside this operation.');
}

export function operation(name: string, description: string, input: string, output: string, ...effects: [Effect,...Effect[]]): Operation {
  return { name, description, input, output, effects };
}

export function validateCatalog<A extends string>(catalog: Catalog<A>) {
  const names = new Set<string>();
  const allowed = new Set<Effect>(effects);
  for (const [action, definition] of Object.entries<Operation>(catalog)) {
    const {name,input,output,description,effects} = definition;
    if (names.has(name) || !name || action !== input || !description || !output || !effects?.length ||
        effects.some(effect => !allowed.has(effect)) || new Set(effects).size !== effects.length)
      throw invalid('Invalid operation registration: ' + action);
    names.add(name);
    Object.freeze(effects);
    Object.freeze(definition);
  }
  return Object.freeze(catalog);
}

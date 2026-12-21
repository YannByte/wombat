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
  effectsFor?(input:object):readonly Effect[];
}
export type Catalog<A extends string=string> = Record<A, Operation>;
export type Result<T> = {
  status: 'completed' | 'in_progress' | 'waiting' | 'failed' | 'blocked' | 'partial';
  summary: string;
  data?: T;
  next?: { operation: string; id?:string; continueToken?: string; runId?:string; arguments?:string[]; requiredInputs?:string[] };
};
export type Limits = {effects?:readonly string[];models?:readonly string[];maxSessions?:number};
export type BindingLimits = {models?:readonly (string|undefined)[];sessions?:number};

export function enforceLimits(limits:Limits,operation:string,effects:readonly Effect[],bindings:BindingLimits={}) {
  const effect=effects.find(item=>limits.effects && !limits.effects.includes(item)) ??
    (bindings.models?.some(model=>model!==undefined && limits.models && !limits.models.includes(model))?'model':
      bindings.sessions!==undefined && limits.maxSessions!==undefined && bindings.sessions>limits.maxSessions?'sessions':undefined);
  if (effect) throw new CoreError('POLICY_DENIED','Operation outside host policy.',{operation,effect});
}

export function checkOperation(limits:Limits,operation:Operation,input:object,bindings:BindingLimits) {
  const effects=operation.effectsFor?.(input)??operation.effects;
  checkEffects(operation,operation.name,effects);
  enforceLimits(limits,operation.name,effects,bindings);
}

export type OperationScope=Readonly<{
  project:string; operation:string; details:object; bindings?:BindingLimits; effects:readonly Effect[];
}>;
export type Authorize=(scope:OperationScope,expectedId?:string)=>string;
type ScopePolicy={continues?:readonly Operation[]};
export type ScopeProvider=(operation:Operation,fingerprint:string,policy?:ScopePolicy)=>Authorize;

// Continuations must use an existing scope, and both declarations must
// permit the requested effects. Only the owning plugin knows the run lineage.
export function scopeProvider(record:(scope:OperationScope & {assembly:string},expectedId:string|undefined)=>string, limits?:()=>Limits):ScopeProvider {
  return (operation,assembly,policy)=>(scope,expectedId)=>{
    if (policy?.continues) {
      checkEffects(operation,operation.name,scope.effects);
      const original=policy.continues.find(item=>item.name===scope.operation);
      if (!original || !expectedId) throw invalid('Missing authorization for the original operation.');
      checkEffects(original,scope.operation,scope.effects);
    } else checkEffects(operation,scope.operation,scope.effects);
    if (limits) enforceLimits(limits(),scope.operation,scope.effects,scope.bindings);
    return record({...scope,assembly},expectedId);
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

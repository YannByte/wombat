import {CoreError} from '@wombat/protocol/contracts';
import type {ExplorationResult} from '@wombat/protocol/contracts';

type Revision=Readonly<{changeId:string;revision:string}>;
export type Attempt=Readonly<{
  attemptId:string;
  revision?:Revision;
  evidence?:Readonly<NonNullable<ExplorationResult['selection']>['pool'][number]>;
  role:string;
  metadata?:Readonly<Record<string,string>>;
  parents?:readonly Revision[];
  reason:string;
}>;

// Contexts expose only operations approved for the selected method. A method
// can suggest references, never publish a selection or grant a write.
export interface ImprovementContext {
  readonly explorationId:string;
  readonly signal:AbortSignal;
  readonly task?:import('./task-context.js').TaskContext;
  readonly finding?:import('./services/repair.js').RepairContext;
  remaining():Readonly<{sessions:number;timeMs:number}>;
  history():readonly Attempt[];
}
export interface ImprovementOutcome {
  readonly candidates:readonly Revision[];
  readonly gaps:readonly string[];
  readonly reason?:string;
  // Name one assessed attempt for independent verification, or submit
  // deliveries for anonymous comparison. Neither path authorizes a write.
  readonly verify?:string;
  readonly deliveries?:readonly NonNullable<ExplorationResult['selection']>['pool'][number][];
  readonly recheckId?:string;
}

export interface Improver {
  readonly id:string;
  readonly reflection?:import('./ports/reflector.js').Reflector;
  readonly task?:import('./task-context.js').TaskPolicy;
  improve(context:ImprovementContext):ImprovementOutcome|Promise<ImprovementOutcome>;
}

// A method can return only revisions committed by the owner of this exploration.
export async function runMethod(method:Improver,expected:string,context:ImprovementContext) {
  if (method.id!==expected) throw new CoreError('CHANGE_CONFLICT','Improver binding changed.');
  const outcome=await method.improve(Object.freeze(context));
  const history=context.history();
  if (outcome.candidates.some(c=>!history.some(a=>a.revision?.changeId===c.changeId && a.revision.revision===c.revision)))
    throw new CoreError('CHANGE_CONFLICT','The method returned an unregistered revision.');
  if (context.finding && (outcome.verify!==undefined || outcome.deliveries!==undefined) ||
      context.task && outcome.recheckId!==undefined)
    throw new CoreError('CHANGE_CONFLICT','The method returned a result outside its authorized operations.');
  if (outcome.verify!==undefined) {
    const selected=history.find(a=>a.attemptId===outcome.verify);
    if (outcome.deliveries || !selected?.revision || !selected.evidence || !outcome.candidates.some(c=>
        c.changeId===selected.revision?.changeId && c.revision===selected.revision.revision))
      throw new CoreError('CHANGE_UNVERIFIED','The nominated attempt lacks a registered revision and trial.');
  }
  return outcome;
}

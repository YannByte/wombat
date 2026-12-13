import {CoreError} from '@wombat/protocol/shared';

export type Allocation={allocated:number;spent:number;closed:boolean};
type Budget={sessions:number;maxSessions:number};

const invalid=()=>new CoreError('INVALID_RECORD','Inconsistent session allocation.');
function checked(value:number) {
  if (!Number.isSafeInteger(value)||value<0) throw invalid();
  return value;
}

export function available(budget:Budget,children:Allocation[]) {
  const reserved=children.reduce((n,child)=>{
    const left=checked(checked(child.allocated)-checked(child.spent));
    return n+(child.closed?0:left);
  },0);
  return checked(checked(budget.maxSessions)-checked(budget.sessions)-reserved);
}

// The owner checkpoints the reservation before dispatch. Only the owner settles it.
export function allocate(budget:Budget,children:Allocation[],child:Allocation,requested:number) {
  if (child.closed||!children.includes(child)||!checked(requested)) throw invalid();
  const grant=Math.min(available(budget,children),requested);
  if (!grant) throw new CoreError('SESSION_LIMIT','No more sessions can be allocated.');
  child.allocated+=grant;
  return grant;
}

export function settle(budget:Budget,child:Allocation,cumulative:number,closed:boolean) {
  const delta=checked(checked(cumulative)-checked(child.spent));
  if (child.closed && (!closed||delta) || cumulative>child.allocated || budget.sessions+delta>budget.maxSessions)
    throw invalid();
  child.spent=cumulative;
  child.closed=closed;
  budget.sessions+=delta;
  return delta;
}

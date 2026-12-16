import {originals,revisions,type Choice} from './services/batch-context.js';
import type {ExplorationResult} from '@wombat/protocol/contracts';
import {CoreError} from '@wombat/protocol/contracts';
import {allocate,available,settle,type Allocation} from '@wombat/runtime';

const budget=(report:ExplorationResult)=>({sessions:report.sessions,maxSessions:report.budget.maxSessions});

export function allocations(report:ExplorationResult) {
  return [
    ...report.controls?.map(c=>c.allocation)??[],
    ...report.batches.flatMap(r=>originals(r).flatMap(d=>d.control?[d.control.allocation]:[])??[]),
    ...report.batches.flatMap(round=>revisions(round).flatMap(c=>[
    ...c.allocation?[c.allocation]:[], ...c.samples?.map(sample=>sample.allocation)??[],
  ]))];
}

// Full validation is sequential. Only reserve the remaining calls for the
// current pair, after all targeted branches have released their grants.
export function reservePair(report:ExplorationResult,grant:Allocation,limit:number,reserved=0) {
  const ledger=allocations(report);
  const free=Math.max(0,available(budget(report),ledger)-reserved);
  const extra=Math.min(free,limit-grant.allocated);
  if (extra>0) allocate(budget(report),ledger,grant,extra);
  return grant.allocated>grant.spent;
}

// Reserve the whole batch before dispatch. No fast branch can spend a sibling's
// minimum. Each evaluation enforces its own frozen cap, including follow-up
// reviews and invalid-output retries. Release the unused share on settlement.
export function reserveBatch(report:ExplorationResult,batch:Choice[],minimum:number,reserved=0) {
  const limit=budget(report);
  const ledger=allocations(report);
  const free=()=>Math.max(0,available(limit,ledger)-reserved);
  const pending=batch.filter(c=>!c.allocation);
  // On explicit resume, a cancelled branch may have spent its original
  // grant. Restore capacity from the parent's remaining balance only.
  for (const choice of batch) {
    const child=choice.allocation;
    if (!child || child.closed || child.allocated-child.spent>=minimum) continue;
    const extra=Math.min(free(),minimum-child.allocated+child.spent);
    if (extra>0) allocate(limit,ledger,child,extra);
    if (child.allocated===child.spent) throw new CoreError('SESSION_LIMIT','No sessions left to resume the branch.');
  }
  if (!pending.length) return;
  const share=Math.floor(free()/pending.length);
  if (share<minimum) throw new CoreError('SESSION_LIMIT','Insufficient sessions for the full batch.');
  for (const choice of pending) {
    const child={allocated:0,spent:0,closed:false};
    choice.allocation=child;
    ledger.push(child);
    allocate(limit,ledger,child,share);
  }
}

export function settleBranch(report:ExplorationResult,choice:Pick<Choice,'allocation'>,sessions:number,closed:boolean) {
  if (!choice.allocation) throw new CoreError('INVALID_RECORD','Missing branch allocation.');
  const limit=budget(report);
  settle(limit,choice.allocation,sessions,closed);
  report.sessions=limit.sessions;
}

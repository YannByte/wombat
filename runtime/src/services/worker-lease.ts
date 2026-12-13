import type {Segment} from '../time.js';

export type Lease=Segment & {id:string;pid:number;processStartedAt:number};
export function validLease(value:unknown):value is Lease {
  const lease=value as Lease;
  return !!lease && typeof lease.id==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(lease.id) &&
    [lease.pid,lease.processStartedAt,lease.previousElapsed,lease.timeoutMs,lease.lastElapsed,lease.renewedAt,lease.expires]
      .every(n=>Number.isSafeInteger(n)&&n>=0) && lease.pid>0 && lease.pid<=2147483647 &&
    Number.isFinite(lease.since) && lease.since>=0 && lease.previousElapsed<=lease.lastElapsed &&
    lease.lastElapsed<=lease.timeoutMs && lease.expires-lease.renewedAt===15000;
}

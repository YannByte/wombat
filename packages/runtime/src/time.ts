// Wall time expires ownership. Only the owner's monotonic clock spends active time.
export interface Segment {
  previousElapsed:number;
  timeoutMs:number;
  since:number;
  lastElapsed:number;
  renewedAt:number;
  expires:number;
}
const ttl=15_000;
export function startSegment(previousElapsed:number,timeoutMs:number,now=Date.now(),since=performance.now()):Segment {
  return {previousElapsed,timeoutMs,since,lastElapsed:previousElapsed,renewedAt:now,expires:now+ttl};
}

export function elapsed(segment:Segment,now=performance.now()) {
  const measured=segment.previousElapsed+Math.max(0,Math.ceil(now-segment.since));
  return Math.min(segment.timeoutMs,Math.max(segment.lastElapsed,measured));
}

export function renew(segment:Segment,now=Date.now(),tick=performance.now()) {
  if (now>=segment.expires) return false;
  segment.lastElapsed=elapsed(segment,tick);
  segment.renewedAt=now;
  segment.expires=now+ttl;
  return true;
}

export function interruptedElapsed(segment:Segment,now=Date.now()) {
  // No work may run beyond expiry. Charge the uncertain interval conservatively.
  const end=now<segment.renewedAt?segment.expires:Math.min(segment.expires,now);
  return Math.min(segment.timeoutMs,segment.lastElapsed+end-segment.renewedAt);
}

export function heartbeat(checkpoint:()=>void) {
  const controller=new AbortController();
  const timer=setInterval(()=>{
    try { checkpoint(); }
    catch (error) { clearInterval(timer); controller.abort(error); }
  },ttl/4);
  timer.unref();
  return {signal:controller.signal,close:()=>clearInterval(timer)};
}

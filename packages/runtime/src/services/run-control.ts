import { CoreError } from '../contracts.js';
import type { StepWindow } from '../step.js';

export function monitorCancellation(read:()=>'pause'|'cancel'|'stop'|undefined,parentCheck?:()=>boolean|void,step?:StepWindow) {
  const controller=new AbortController();
  let reason='CANCELLED';
  let pausePending=false;
  const poll=(boundary:boolean,timeoutMs?:number)=>{
    if (controller.signal.aborted) return;
    try {
      // Pausing waits for a dispatch boundary. Polls never interrupt an
      // in-flight model call merely because its parent requested a pause.
      const inherited=boundary && parentCheck?.();
      const mode=read();
      pausePending=mode==='pause'||!!inherited;
      if (mode==='stop'||mode==='cancel') reason=mode==='stop'?'STOPPED':'CANCELLED';
      else if (!boundary) return;
      else if (pausePending) reason='PAUSED';
      else {
        const limit=timeoutMs===undefined?step?.reason():step?.admit(timeoutMs);
        if (!limit) return;
        reason=limit;
      }
      controller.abort(new CoreError('CANCELLED','Run control requested.'));
    } catch (error) { controller.abort(error); }
  };
  const timer=setInterval(()=>poll(false),250);
  timer.unref();
  // Let each child pause at its own boundary without aborting active siblings.
  const childBoundary=()=>{poll(false);return pausePending;};
  return {signal:controller.signal,check:()=>poll(true),admit:(timeoutMs:number)=>poll(true,timeoutMs),childBoundary,reason:()=>reason,close:()=>clearInterval(timer)};
}

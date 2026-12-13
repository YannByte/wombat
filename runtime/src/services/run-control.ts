import { CoreError } from '@wombat/protocol/shared';
import type { StepWindow } from '../step.js';
import { type StoragePort, type RecordStore } from '../storage.js';

type Control='pause'|'cancel'|'stop';
type Action=`${string}_${Control}`;
const priority={pause:1,cancel:2,stop:3};

export function stopRequested(store:RecordStore,segmentId?:string) {
  return !!segmentId && store.read('control',segmentId)?.value==='stop';
}

// Scope each request to one lease. A delayed request cannot affect a successor.
export function requestControl(project:string,transaction:StoragePort,action:Action,segmentId:string,active?:string) {
  if (!active || active!==segmentId) throw new CoreError('CHANGE_CONFLICT','The selected segment is no longer running.');
  const mode:Control=action.endsWith('_pause')?'pause':action.endsWith('_stop')?'stop':'cancel';
  transaction(transaction.files.open(project),db=>{
    const prior=db.read('control',segmentId);
    if (!prior || priority[prior.value as Control]<priority[mode]) db.save('control',segmentId,mode,prior?.version??0);
  });
}

export function watchCancellation(project:string,transaction:StoragePort,segmentId:string,parentCheck?:()=>boolean|void,step?:StepWindow) {
  const ws=transaction.files.open(project);
  const controller=new AbortController();
  let reason='CANCELLED';
  let pausePending=false;
  const poll=(boundary:boolean,timeoutMs?:number)=>{
    if (controller.signal.aborted) return;
    try {
      // Pausing waits for a dispatch boundary. Polls never interrupt an
      // in-flight model call merely because its parent requested a pause.
      const inherited=boundary && parentCheck?.();
      const mode=transaction(ws,db=>db.read('control',segmentId)?.value);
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

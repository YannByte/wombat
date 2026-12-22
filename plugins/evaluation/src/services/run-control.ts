import {CoreError,type RunState} from '@wombat/runtime/contracts';
import {monitorCancellation,type RecordStore,type StoragePort,type StepWindow} from '@wombat/runtime';

type Control='pause'|'cancel'|'stop';
type Action=`${string}_${Control}`;
const priority={pause:1,cancel:2,stop:3};

function control(value:unknown):Control|undefined {
  if(value===undefined||value==='pause'||value==='stop'||value==='cancel') return value;
  throw new CoreError('INVALID_RECORD','Invalid control request.');
}

export function stopRequested(store:RecordStore,segmentId?:string) {
  return !!segmentId && control(store.read('control',segmentId)?.value)==='stop';
}

// Scope each request to one lease. A delayed request cannot affect a successor.
export function requestControl(project:string,transaction:StoragePort,action:Action,segmentId:string,active?:string) {
  if (!active || active!==segmentId) throw new CoreError('CHANGE_CONFLICT','The selected segment is no longer running.');
  const mode:Control=action.endsWith('_pause')?'pause':action.endsWith('_stop')?'stop':'cancel';
  transaction(transaction.files.open(project),db=>{
    const prior=db.read('control',segmentId);
    const previous=control(prior?.value);
    if (!previous || priority[previous]<priority[mode]) db.save('control',segmentId,mode,prior?.version??0);
  });
}

export function watchCancellation(project:string,transaction:StoragePort,segmentId:string,parentCheck?:()=>boolean|void,step?:StepWindow) {
  const ws=transaction.files.open(project);
  return monitorCancellation(()=>transaction(ws,db=>control(db.read('control',segmentId)?.value)),parentCheck,step);
}

export function runStatus(run:{status:string; reason?:string; recoverable?:boolean},
    exhausted:readonly string[], stalled:readonly string[]=[]):Pick<RunState,'status'|'reason'> {
  const {status,reason}=run;
  if (status==='running') return {status};
  if (status==='completed') return {status,reason:'goal_reached'};
  if (status==='planned'||status==='ready') return {status:'paused',reason:'awaiting_start'};
  if (status==='awaiting_proposal'||status==='awaiting_review') return {status:'paused',reason:status};
  if (status==='interrupted'||status==='paused'||status==='cancelled'||'recoverable' in run && run.recoverable)
    return {status:'paused',reason:reason==='STEP_BUDGET'?'yielded':reason==='CANCELLED'?'cancelled':
      reason==='AWAITING_REVIEW'?'awaiting_review':reason==='STEP_BUDGET_TOO_SMALL'?'step_budget_too_small':'interrupted'};
  if (reason==='STOPPED') return {status:'completed',reason:'stopped'};
  if (exhausted.includes(reason??''))
    return {status:'completed',reason:'budget_exhausted'};
  if (stalled.includes(reason??''))
    return {status:'completed',reason:'no_progress'};
  return {status:'failed',reason:reason?.toLowerCase()??'failed'};
}

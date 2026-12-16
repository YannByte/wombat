import {CoreError,type Command,type ExplorationResult,type ImprovementResult} from '@wombat/protocol/contracts';
import {isImprovementResult,isExplorationResult} from '@wombat/protocol/records';
import {digest,object,validLease,fingerprint} from '@wombat/runtime';
import type {ImprovementStorage} from '../storage.js';
import {attemptsOf} from './exploration-record.js';
import {trialRef} from './selection.js';

import {explorationId} from './identity.js';

const invalid=()=>new CoreError('INVALID_RECORD','Invalid exploration identity or history.');

// Project the task journal on demand. Never persist a second copy of trial facts.
function taskResult(project:string,report:ExplorationResult):ImprovementResult {
  const {baseline,method,explorationId,assemblySha256,status,segmentId,reason,runState,handoff,selection,recommendation}=report;
  if (!assemblySha256) throw invalid();
  const attempts=attemptsOf(report).map(({attemptId,role,reason,revision,evidence})=>({attemptId,role,reason,revision,evidence:evidence && trialRef(evidence)}));
  const candidates=new Map(attempts.flatMap(a=>a.revision?[[fingerprint(a.revision),a.revision] as const]:[]));
  return {kind:'improvement',project,source:{baseline},method,explorationId,assemblySha256,
    status,segmentId,reason,runState,handoff,attempts,candidates:[...candidates.values()],selection,recommendation};
}

export function explorationById(storage:ImprovementStorage,requested:string,id:string,stopSegment?:string) {
  const project=storage.files.projectRoot(requested);
  const ws=storage.files.open(project);
  const row=storage(ws,db=>db.read('exploration',id));
  if (!row) return;
  const saved=row.value;
  if (!object(saved)) throw invalid();
  const report=saved.report;
  if (isExplorationResult(report)) {
    if (report.explorationId!==id || explorationId(project,{baseline:report.baseline})!==id ||
        storage.files.locate(report.baseline.evaluationId)?.project!==project) throw invalid();
    // The task owner revalidates its comparison, trial references and recommendation.
    return report;
  }
  if (!isImprovementResult(report) || report.explorationId!==id || report.project!==project ||
      !('findingId' in report.source) || explorationId(project,report.source)!==id ||
      report.handoff || report.selection || report.recommendation || report.attempts.length>1 || report.candidates.length>1 ||
      report.attempts.some(a=>a.attemptId!==digest(id+'/1')) ||
      (report.status==='running')!==(saved.lease!==undefined) ||
      saved.lease!==undefined && !validLease(saved.lease)) throw invalid();
  if (report.status==='stopped') return report;
  if (stopSegment && report.segmentId===stopSegment) {
    const stopped:ImprovementResult={...report,status:'stopped',reason:'STOPPED'};
    storage(ws,db=>db.save('exploration',id,{report:stopped},row.version));
    return stopped;
  }
  if (validLease(saved.lease) && !storage.leases.live(project,saved.lease))
    return {...report,status:'paused' as const,reason:'EXPLORATION_WORKER_LOST'};
  return report;
}

type HistoryRequest=Extract<Command,{action:'improvement_status'|'improvement_stop'}>;
type TaskRead=Extract<Command,{action:'exploration_status'|'exploration_stop'}>;

export async function readProgress(storage:ImprovementStorage,request:HistoryRequest,
    task:(request:TaskRead)=>Promise<ExplorationResult>) {
  const project=storage.files.projectRoot(request.project);
  const stopping=request.action==='improvement_stop';
  const record=explorationById(storage,project,request.explorationId,stopping?request.segmentId:undefined);
  if (!record) throw new CoreError('INVALID_ARGUMENT','Unknown exploration.');
  if (record.kind==='improvement') return record;
  const {baseline}=record;
  const state=await task(stopping?{action:'exploration_stop',baseline,segmentId:request.segmentId}:
    {action:'exploration_status',baseline});
  if (state.explorationId!==request.explorationId) throw invalid();
  return taskResult(project,state);
}

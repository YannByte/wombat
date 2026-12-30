import {CoreError,type Command,type ExplorationResult,type ImprovementResult} from '../contracts.js';
import {isImprovementResult,isExplorationResult} from '../generated/validate-records.js';
import {object,fingerprint} from '@wombat/runtime';
import type {ImprovementStorage} from '../storage.js';
import {attemptsOf} from './exploration-record.js';
import {trialRef} from './selection.js';

import {explorationUsage,tokenUsage,type UsageReader} from './token-usage.js';
import {readProposal} from './proposal.js';
import {explorationId} from './identity.js';

const invalid=()=>new CoreError('INVALID_RECORD','Invalid exploration identity or history.');

// Project the task journal on demand. Never persist a second copy of trial facts.
export function taskResult(project:string,report:ExplorationResult):ImprovementResult {
  const {baseline,method,explorationId,assemblySha256,status,segmentId,reason,runState,handoff,selection}=report;
  if (!assemblySha256) throw invalid();
  const attempts=attemptsOf(report).map(({attemptId,role,reason,revision,evidence,metadata,reusedFrom})=>({attemptId,role,reason,revision,metadata,reusedFrom,evidence:evidence && trialRef(evidence)}));
  const nominations=new Set(report.nominations);
  const candidates=new Map(attempts.flatMap(a=>a.revision && nominations.has(a.attemptId)?[[fingerprint(a.revision),a.revision] as const]:[]));
  const {methodRevision,lessons,decision}=report;
  const gaps=[...new Set(report.batches.flatMap(b=>b.gaps))];
  return {kind:'improvement',project,source:{baseline,planId:report.planId},observations:report.observations,preview:report.preview,reuse:report.budget.reuse,method,explorationId,assemblySha256,
    methodRevision,lessons,decision,gaps,
    status,segmentId,reason,runState,handoff,attempts,candidates:[...candidates.values()],selection};
}

export function explorationById(storage:ImprovementStorage,requested:string,id:string,stopSegment?:string,includeUsage=false) {
  const project=storage.files.projectRoot(requested);
  const ws=storage.files.open(project);
  const row=storage(ws,db=>db.read('exploration',id));
  if (!row) return;
  const saved=row.value;
  if (!object(saved)) throw invalid();
  const report=saved.report;
  if (isImprovementResult(report) && 'proposalId' in report.source) {
    const saved=readProposal(storage,project,id,stopSegment);
    return includeUsage&&saved.report.runState?{...saved.report,tokenUsage:tokenUsage(saved.report.runState?.usage.sessions??0,saved.calls)}:saved.report;
  }
  if (isExplorationResult(report)) {
    if (report.status==='stopped' && saved.seal!==fingerprint(report) || report.explorationId!==id || explorationId(project,{baseline:report.baseline,planId:report.planId})!==id ||
        storage.files.locate(report.baseline.evaluationId)?.project!==project) throw invalid();
    // The task owner revalidates its comparison, trial references and selected artifacts.
    return report;
  }
  throw invalid();
}

export function resolveResume(storage:ImprovementStorage,request:Extract<Command,{action:'improvement_resume'}>):import('../operations.js').ResumeCommand {
  const record=explorationById(storage,request.project,request.explorationId);
  if (!record) throw new CoreError('INVALID_ARGUMENT','Unknown exploration.');
  const source=record.kind==='improvement'?record.source:{baseline:record.baseline,planId:record.planId};
  if ('proposalId' in source) return {...request,proposal:readProposal(storage,request.project,request.explorationId).proposal};
  if (request.handoffId||request.result) throw invalid();
  return {...request,...source};
}

type HistoryRequest=Extract<Command,{action:'improvement_status'|'improvement_stop'}>;
type TaskRead=Extract<Command,{action:'exploration_status'|'exploration_stop'}>;

export async function readProgress(storage:ImprovementStorage,request:HistoryRequest,
    task:(request:TaskRead)=>Promise<ExplorationResult>,usageReader:()=>UsageReader) {
  const project=storage.files.projectRoot(request.project);
  const stopping=request.action==='improvement_stop';
  const includeUsage=!stopping && request.includeUsage;
  const record=explorationById(storage,project,request.explorationId,stopping?request.segmentId:undefined,includeUsage);
  if (!record) throw new CoreError('INVALID_ARGUMENT','Unknown exploration.');
  if (record.kind==='improvement') return record;
  const {baseline,planId}=record;
  const state=await task(stopping?{action:'exploration_stop',baseline,planId,segmentId:request.segmentId}:
    {action:'exploration_status',baseline,planId});
  if (state.explorationId!==request.explorationId) throw invalid();
  const result=taskResult(project,state);
  if (includeUsage) result.tokenUsage=explorationUsage(project,state,usageReader());
  return result;
}

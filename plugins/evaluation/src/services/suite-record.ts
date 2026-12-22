import { isSuiteResult } from '../generated/validate-records.js';
import {verifySummary} from './summary.js';
import {suiteUsage,taskRowUsage} from './trial-usage.js';
import {stampSuite} from './run-state.js';
import type {EvaluationStorage} from '../storage.js';
import {stopRequested} from './run-control.js';
import {digest, elapsed, interruptedElapsed, renew, settle, storageError, type Lease, type RecordStore, validLease} from '@wombat/runtime';
import { CoreError, type SuiteResult } from '../contracts.js';
import { object } from '@wombat/workspace';
import { conflict, decodeEvaluation, invalid, uuid } from './records.js';

type Journal = {version:1; result:SuiteResult; lease?:Lease; requests:{id:string;action:string}[]};
function read(store:RecordStore,project:string,id:string) {
  const row=store.read('suite',id);
  if (!row) throw storageError();
  const raw=row.value;
  if (!object(raw) || raw.version!==1 || !isSuiteResult(raw.result) || raw.result.kind!=='suite' ||
      raw.result.project!==project || raw.result.suiteRunId!==id || !Array.isArray(raw.requests) || raw.requests.length>256 ||
      raw.requests.some(r=>!object(r)||typeof r.id!=='string'||typeof r.action!=='string') ||
      (raw.result.status==='running')!==(raw.lease!==undefined) || raw.lease!==undefined && !validLease(raw.lease)) throw storageError();
  if (raw.result.needs.task!==!!raw.result.interactionSha256 ||
      raw.result.rows.some(row=>(row.metric==='activation')!==(row.caseType==='skill_trigger'))) throw storageError();
  if (raw.result.summary) verifySummary(raw.result,raw.result.summary);
  return {state:raw as Journal,version:row.version};
}
export function saveSuite(transaction: EvaluationStorage, result:SuiteResult) {
  stampSuite(result);
  const ws=transaction.files.open(result.project);
  transaction(ws,store=>store.save('suite',result.suiteRunId,{version:1,result,requests:[]},0));
  return result;
}

// Agent selection must not reconcile leases or charge a child run.
export function suiteAgent(transaction:EvaluationStorage,project:string,id:string) {
  if (!uuid.test(id)) throw invalid('Invalid suite ID.');
  const ws=transaction.files.open(transaction.files.projectRoot(project));
  return transaction(ws,store=>read(store,ws.project,id).state.result);
}

export function openSuite(transaction: EvaluationStorage, project:string,id:string,request?:{requestId:string;action:'suite_run'|'suite_resume';continueToken?:string},executionScopeSha256?:string,stopSegment?:string) {
  if (!uuid.test(id)) throw invalid('Invalid suite ID.');
  const ws=transaction.files.open(project);
  return transaction(ws,store=>{
    const {state,version}=read(store,project,id);
    let expected=version;
    const {result,lease}=state;
    const save=(db:RecordStore)=>{
      stampSuite(result);
      expected=db.save('suite',id,state,expected);
    };
    if (lease && !transaction.leases.live(project,lease)) {
      result.elapsedMs=interruptedElapsed(lease);
      const stopped=stopRequested(store,result.segmentId);
      const expired=result.elapsedMs>=result.timeoutMs;
      result.status=stopped||expired?'stopped':'interrupted';
      result.reason=stopped?'STOPPED':expired?'TIME_LIMIT':'SUITE_WORKER_LOST';
      // A child can persist a charge after the last suite heartbeat. Reconcile
      // under the same transaction as the takeover, even for a terminal stop.
      for (const row of result.rows) {
        if (!row.children?.some(child=>!child.closed)) continue;
        const recovered=[];
        for (const child of row.children) {
          const saved=store.read('evaluation',child.evaluationId);
          if (!saved) throw storageError();
          const {plan,runs}=decodeEvaluation(project,child.evaluationId,saved);
          if (plan.parentRun?.kind!=='suite'||plan.parentRun.id!==id||plan.fixture?.caseId!==row.caseId||
              plan.fixture.revision!==row.revision||runs.length>1) throw storageError();
          const run=runs[0];
          if (run) recovered.push(run);
          if (!child.closed) settle(result,child,run?.sessions??0,stopped||expired||run?.status==='completed'||run?.status==='failed'&&!run.recoverable);
        }
        row.usage=taskRowUsage(recovered,result.models.length);
      }
      result.usage=suiteUsage(result);
      delete state.lease;
      save(store);
    }
    if (stopSegment && result.segmentId===stopSegment && result.status==='interrupted') {
      result.status='stopped';
      result.reason='STOPPED';
      for (const row of result.rows) for (const child of row.children??[]) child.closed=true;
      save(store);
    }
    if (!request) return {result,requests:state.requests};
    if (request.continueToken && request.continueToken!==result.runState?.continueToken) return {result};
    const prior=state.requests.find(r=>r.id===request.requestId);
    if (prior) {
      if (prior.action!==request.action) throw conflict('Request ID already used.');
      return {result};
    }
    if (!request.requestId.trim() || state.requests.length>=256) throw invalid('Invalid suite request history.');
    if (result.status!==(request.action==='suite_run'?'planned':'interrupted')) throw conflict('Suite cannot start in its current state.');
    if (!executionScopeSha256 || result.executionScopeSha256 && executionScopeSha256!==result.executionScopeSha256) throw conflict('No matching suite scope.');
    result.executionScopeSha256=executionScopeSha256;
    if (result.elapsedMs>=result.timeoutMs) throw conflict('The suite time budget is exhausted.');
    const owner=transaction.leases.acquire(project,result.elapsedMs,result.timeoutMs);
    result.segmentId=digest(owner.id);
    result.status='running';
    delete result.reason;
    delete result.summary;
    state.lease=owner;
    state.requests.push({id:request.requestId,action:request.action});
    try {save(store);}
    catch (error) {transaction.leases.release(owner);throw error;}
    const checkpoint=()=>transaction(ws,store=>{
      const {state:active}=read(store,project,id);
      if (active.lease?.id!==owner.id || !transaction.leases.live(project,active.lease) || !renew(owner)) throw conflict('Suite worker changed.');
      result.elapsedMs=elapsed(owner);
      if (result.status!=='running') delete state.lease;
      if (!isSuiteResult(result)) throw new CoreError('INVALID_RECORD','Invalid suite checkpoint.');
      save(store);
    });
    return {result,work:{checkpoint,remaining:()=>owner.timeoutMs-elapsed(owner),close:()=>transaction.leases.release(owner)}};
  });
}

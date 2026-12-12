import {randomUUID} from 'node:crypto';
import path from 'node:path';
import { CoreError, validateHarnessResult, type SuiteResult } from '@wombat/protocol';
import { readChecked,saveChecked,storageError,withWorkspaceLock,wombatWorkspace } from '../../infra/workspace-files.js';
import { object } from '../../infra/workspace-inventory.js';
import {alive,conflict,invalid,uuid,validLease,type Lease} from './records.js';

type Journal = {version:1; result:SuiteResult; lease?:Lease; requests:{id:string;action:string}[]};
const fileOf=(project:string,id:string)=>{
  if (!uuid.test(id)) throw invalid('Invalid suite ID.');
  return path.join(wombatWorkspace(project).root,'suites',id+'.json');
};
function read(file:string,project:string,id:string):Journal {
  const raw=readChecked(file);
  if (!object(raw) || raw.version!==1 || !validateHarnessResult(raw.result) || raw.result.kind!=='suite' ||
      raw.result.project!==project || raw.result.suiteRunId!==id || !Array.isArray(raw.requests) || raw.requests.length>256 ||
      raw.requests.some(r=>!object(r)||typeof r.id!=='string'||typeof r.action!=='string') ||
      (raw.result.status==='running')!==(raw.lease!==undefined) || raw.lease!==undefined && !validLease(raw.lease)) throw storageError();
  return raw as Journal;
}
export function saveSuite(result:SuiteResult) {
  const file=fileOf(result.project,result.suiteRunId);
  withWorkspaceLock(file,()=>saveChecked(file,{version:1,result,requests:[]}),true);
  return result;
}

export function openSuite(project:string,id:string,request?:{requestId:string;action:'suite_run'|'suite_resume'}) {
  const file=fileOf(project,id);
  return withWorkspaceLock(file,()=>{
    const state=read(file,project,id);
    const {result,lease}=state;
    if (lease && (Date.now()>=lease.expires || !alive(lease.pid))) {
      result.elapsedMs=lease.previousElapsed+Math.max(0,Math.min(lease.expires,Date.now())-lease.start);
      result.status='interrupted';
      result.reason='SUITE_WORKER_LOST';
      delete state.lease;
      saveChecked(file,state);
    }
    if (!request) return {result,requests:state.requests};
    const prior=state.requests.find(r=>r.id===request.requestId);
    if (prior) {
      if (prior.action!==request.action) throw conflict('Request ID already used.');
      return {result};
    }
    if (!request.requestId.trim() || state.requests.length>=256) throw invalid('Invalid suite request history.');
    if (result.status!==(request.action==='suite_run'?'planned':'interrupted')) throw conflict('Suite cannot start in its current state.');
    const start=Date.now(), previousElapsed=result.elapsedMs;
    const owner={id:randomUUID(),pid:process.pid,start,previousElapsed,expires:start+Math.max(1,result.timeoutMs-previousElapsed)};
    result.status='running';
    delete result.reason;
    state.lease=owner;
    state.requests.push({id:request.requestId,action:request.action});
    saveChecked(file,state);
    const checkpoint=()=>withWorkspaceLock(file,()=>{
      const active=read(file,project,id);
      if (active.lease?.id!==owner.id) throw conflict('Suite worker changed.');
      result.elapsedMs=previousElapsed+Math.max(0,Date.now()-start);
      if (result.status!=='running') delete state.lease;
      if (!validateHarnessResult(result)) throw new CoreError('INVALID_RECORD','Invalid suite checkpoint.');
      saveChecked(file,state);
    },true);
    return {result,work:{checkpoint,expires:owner.expires}};
  },true);
}

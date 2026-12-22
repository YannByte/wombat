import {lookup} from '@wombat/workspace';
import {recordOperation} from '@wombat/runtime';
type Source={project:string;checkId:string;findingId:string};
import {CoreError} from '@wombat/runtime/contracts';
import type {Repair} from '@wombat/workspace';
import type {DiagnosisStorage} from '../storage.js';
import {readCheck,saveCheck} from './records.js';
import {checked,normalize,type CheckPorts} from './check.js';

export function inspectRepair(storage:DiagnosisStorage,ports:CheckPorts,signal:AbortSignal,context:Source):Repair|undefined {
  const {project,checkId,findingId}=context;
  const past=readCheck(storage,project,checkId);
  const {result}=past;
  const prior=result.findings.find(f=>f.id===findingId);
  if (!prior) throw new CoreError('FINDING_NOT_FOUND','Finding does not belong to this check.');
  if (result.truncated || result.candidate || !result.coverage || prior.status!=='issue' ||
      past.query.task || past.query.evidenceFile) throw new CoreError('CHECK_CONFLICT','Select a confirmed workspace issue.');
  const query=normalize(ports.facts,past.query,ports.rules);
  const repairs=new Map<string,Repair>();
  const current=checked(query,{...ports,repairs},signal);
  const match=current.findings.find(f=>f.id===findingId);
  if (current.truncated || current.factsSha256!==result.factsSha256 || current.assemblySha256!==result.assemblySha256 ||
      match?.status!=='issue' || match.revision!==prior.revision)
    throw new CoreError('CHECK_CONFLICT','The finding changed. Check the workspace again.');
  const edit=repairs.get(findingId);
  if (edit && prior.repairable) return {...edit,checkEvidence:{checkId,findingId}};
}

export function recheckFinding(storage:DiagnosisStorage,ports:CheckPorts,signal:AbortSignal,context:Source,
    operationId:string,candidate:{changeId:string;revision:string}) {
  const {query,result}=readCheck(storage,context.project,context.checkId);
  const original=result.findings.find(f=>f.id===context.findingId);
  if (query.task || query.evidenceFile || result.candidate || result.truncated || !result.coverage || original?.status!=='issue')
    throw new CoreError('CHECK_CONFLICT','Select a confirmed workspace issue.');
  const current=checked(normalize(ports.facts,query,ports.rules),ports,signal);
  if (current.truncated || current.assemblySha256!==result.assemblySha256 || current.factsSha256!==result.factsSha256)
    throw new CoreError('CHECK_CONFLICT','The workspace finding changed.');
  return recheckCandidate(storage,ports,signal,context,operationId,candidate);
}

export function recheckRepair(storage:DiagnosisStorage,ports:CheckPorts,signal:AbortSignal,context:Source,
    explorationId:string,candidate:{changeId:string;revision:string}) {
  const proof=recheckCandidate(storage,ports,signal,context,explorationId,candidate);
  const {result}=readCheck(storage,context.project,context.checkId);
  return {...proof,passed:proof.passed && !!result.findings.find(f=>f.id===context.findingId)?.repairable};
}

function recheckCandidate(storage:DiagnosisStorage,ports:CheckPorts,signal:AbortSignal,context:Source,
    explorationId:string,candidate:{changeId:string;revision:string}) {
  const {project,checkId,findingId}=context;
  const query=normalize(ports.facts,readCheck(storage,project,checkId).query,ports.rules);
  const target={...query,candidate};
  const operation=recordOperation('diagnosis.static-recheck',explorationId,{target,checkId,findingId})!;
  const receipt=storage(storage.files.open(project),db=>lookup(db,operation));
  let recheckId=receipt?.id;
  if (recheckId) {
    const {query:stored,result:committed}=readCheck(storage,project,recheckId);
    storage.files.publishCheck(project,recheckId,JSON.stringify({version:1,query:stored,result:committed}),()=>{
      if (signal.aborted) throw new CoreError('CANCELLED','Cancelled');
    });
  } else {
    const next={...checked(target,ports,signal),previousCheckId:checkId};
    saveCheck(storage,target,next,signal,false,operation);
    recheckId=next.checkId;
  }
  const proof={candidate,recheckId};
  const supported=resolvedFinding(storage,{project,checkId,findingId,...proof});
  return {recheckId,passed:supported};
}

export function supportsRepair(storage:DiagnosisStorage,
    source:{project:string;checkId:string;findingId:string;candidate?:{changeId:string;revision:string};recheckId?:string},ports?:CheckPorts,signal?:AbortSignal) {
  const {project,checkId,findingId,candidate,recheckId}=source;
  if (!candidate || !recheckId) return false;
  const {result:before,query}=readCheck(storage,project,checkId);
  if (ports) {
    const fresh=checked(normalize(ports.facts,query,ports.rules),ports,signal);
    if (fresh.truncated || fresh.assemblySha256!==before.assemblySha256 || fresh.factsSha256!==before.factsSha256)
      throw new CoreError('CHANGE_CONFLICT','The effective Harness changed after the repair review.');
  }
  return !!before.findings.find(f=>f.id===findingId)?.repairable && resolvedFinding(storage,{project,checkId,findingId,candidate,recheckId});
}

function resolvedFinding(storage:DiagnosisStorage,{project,checkId,findingId,candidate,recheckId}:Source & {
    candidate:{changeId:string;revision:string};recheckId:string}) {
  const {result:before}=readCheck(storage,project,checkId);
  const {result:after}=readCheck(storage,project,recheckId);
  const original=before.findings.find(f=>f.id===findingId);
  const resolved=after.findings.find(f=>f.id===findingId);
  return !before.candidate && !before.truncated && !!before.coverage && original?.status==='issue' &&
    after.previousCheckId===checkId && !after.truncated && !!after.coverage && after.assemblySha256===before.assemblySha256 &&
    after.candidate?.changeId===candidate.changeId && after.candidate.revision===candidate.revision &&
    resolved?.status==='passed' && resolved.revision===original.revision && resolved.rule===original.rule &&
    resolved.agent===original.agent && resolved.subject===original.subject;
}

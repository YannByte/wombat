import {matchesSkillRead} from '../trial/skill.js';
import type {EvaluationFiles} from '../storage.js';
import { snapshotPath,safeCandidate, safeFile, type SnapshotInput as Input } from '@wombat/workspace';
import { CoreError, type EvaluationArtifact, type EvaluationPlan, type EvaluationTrial } from '../contracts.js';
import { digest, storageError } from '@wombat/runtime';
export {safeFile,safeCandidate,collectInputs,inputIdentities,outsideProject} from '@wombat/workspace';

const artifactLimit=16*1024*1024;
import path from 'node:path';
import type {SessionTurn} from '@wombat/runtime';
import { invalid, replan, type CandidateSnapshot } from './records.js';

export function entryText(candidate:CandidateSnapshot,baseline:boolean) {
  if (baseline) return candidate.baseline;
  // An omitted, absent entry is not an empty file.
  return candidate.baseline===null && !candidate.candidate && candidate.additionalFiles?.length?null:candidate.candidate;
}

export function variantInputs(files:Input[],candidate:CandidateSnapshot,baseline:boolean):Input[] {
  return [...files,...(candidate.additionalFiles??[]).flatMap(file=>{
    if (file.unsupported || file.session) return [];
    const text=baseline?file.before:file.after;
    return text===null?[]:[{path:snapshotPath(file.path),bytes:Buffer.from(text),executable:false,sha256:digest(text)}];
  })];
}

export function snapshotDigest(candidate: CandidateSnapshot, inputs: EvaluationPlan['inputs']): string {
  return digest(JSON.stringify([candidate.project, safeCandidate(candidate),
    candidate.baseline === null ? null : digest(candidate.baseline),candidate.additionalFiles?.map(f=>[f.path,f.before===null?null:digest(f.before)]), inputs]));
}

export function sandbox(io:EvaluationFiles, trialId: string) {
  return io.trialSandbox(trialId);
}

export function clearTrial(io:EvaluationFiles, trialId: string): void {
  io.clearTrial(trialId);
}

function storedPath(io:EvaluationFiles, trialId: string, name: string): string {
  return io.trialFile(trialId,name);
}

export function outputs(plan:EvaluationPlan) {
  return [...new Set(plan.criteria.flatMap(item=>item.kind==='command'?[]:[item.path]))];
}

export function captureArtifact(io:EvaluationFiles,plan:Pick<EvaluationPlan,'inputs'>,trialId:string,name:string,partial:boolean):EvaluationArtifact {
  const {workspace}=sandbox(io,trialId);
  const known=new Map(plan.inputs.map(input=>[input.path,input.sha256]));
  const file = path.join(workspace, safeFile(name));
  let bytes: Buffer;
  try {
    if (!io.stat(file, { throwIfNoEntry: false })) return { path: name, status: 'missing', partial };
    ({ bytes } = io.readRegularBytes(file,Math.min(io.stat(file).size,artifactLimit)));
  } catch { return { path: name, status: 'unreadable', partial }; }
  const sha256 = digest(bytes);
  const status = known.get(name) === sha256 ? 'unchanged' : known.has(name) ? 'changed' : 'new';
  if (status === 'unchanged') return { path: name, status, partial, sha256, bytes: bytes.length };
  const stored = storedPath(io, trialId, name);
  if (!io.stat(stored,{throwIfNoEntry:false})) io.publishTrial(trialId,name,bytes);
  if (digest(io.readRegularBytes(stored,bytes.length).bytes)!==sha256) throw storageError();
  return { path: name, status, partial, sha256, bytes: bytes.length, storedPath: stored };
}

export function artifactsIntact(io:EvaluationFiles, {trialId,artifacts,trace}:EvaluationTrial):boolean {
  if (trace?.detailSha256) {
    if (trace.detailPath!==detailPath(io,trialId)) return false;
    try { sealedDetails(io, trialId,trace.detailSha256); }
    catch { return false; }
  }
  return artifacts.every(item => {
    if (item.status !== 'new' && item.status !== 'changed') return true;
    const file = storedPath(io, trialId, item.path);
    // Reconstruct the owned path rather than trusting a path in the saved report.
    if (item.storedPath !== file) return false;
    try {
      const { bytes } = io.readRegularBytes(file,Math.min(item.bytes ?? 0,artifactLimit));
      return item.bytes === bytes.length && item.sha256 === digest(bytes);
    } catch { return false; }
  });
}

export function reviewText(io:EvaluationFiles, trialId: string, artifacts: EvaluationArtifact[], name: string): string | undefined {
  const item = artifacts.find(value => value.path === name);
  if (!item || item.partial || !item.sha256 || !item.bytes || item.bytes > 16384 ||
      (item.status !== 'new' && item.status !== 'changed')) return;
  try {
    const { bytes } = io.readRegularBytes(storedPath(io, trialId, name), 16384);
    if (bytes.length !== item.bytes || digest(bytes) !== item.sha256) return;
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (value.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) return value;
  } catch { return; }
}

// Store raw task evidence only alongside private artifacts. Public reports carry a seal.
function detailPath(io:EvaluationFiles, id:string) {
  return io.trialFile(id);
}

const detailLimit=96*1024*1024;

export function archiveTrace(io:EvaluationFiles, id:string, execution:SessionTurn, inputs:Input[], target:string, content:string|null,
    environmentSha256?:string,inputViews?:ReadonlyMap<string,string>,additional?:CandidateSnapshot['additionalFiles'],baseline=false):NonNullable<EvaluationTrial['trace']> {
  const events=execution.events ?? execution.commands.map(event=>({...event,kind:'command' as const}));
  const active=new Set<string>();
  let complete=execution.traceComplete;
  for (const event of events) {
    if (event.phase==='started') active.add(event.itemId);
    else if (!active.delete(event.itemId) || (event.kind==='command' && event.exitCode===undefined)) complete=false;
  }
  // The public event list is an index. The private record retains every event and output.
  const sources=execution.instructionSources??[];
  const sha256=content===null?null:digest(content);
  const observed=sources.filter(source=>source.path===target);
  // Skill reads happen during a turn. Keep launch-time instruction sources unchanged.
  const skill=path.basename(target)==='SKILL.md';
  const skillRead=skill&&content!==null&&observed.every(source=>source.sha256===sha256)&&
    execution.reads?.find(read=>matchesSkillRead(read,path.join(sandbox(io,id).workspace,target),content));
  const loaded=skill?!!skillRead:observed.length===1&&observed[0].sha256===sha256;
  const status=sha256===null && execution.instructionSources && !observed.length?'absent':
    loaded?'observed':'unconfirmed';
  const companions=additional?.map(file=>{
    const text=baseline?file.before:file.after;
    const sha256=text===null || file.unsupported?null:digest(text);
    const observed=file.session?(execution.componentRuns??[]).filter(run=>run.path===file.path):
      sources.filter(source=>source.path===file.path);
    return {path:file.path,sha256,status:file.unsupported?'unsupported' as const:
      !sha256 && !observed.length?'absent' as const:
      sha256 && observed.length && observed.every(event=>event.sha256===sha256)?'observed' as const:'unconfirmed' as const};
  });
  const trace:NonNullable<EvaluationTrial['trace']>={environmentSha256,harness:{target,sha256,status,sources,...(companions?{companions}:{})},complete:complete && !active.size,events:events.slice(0,64)};
  if (skillRead || execution.details || events.length || execution.response!==undefined) {
    const documents=execution.details?.documents ?? inputs.map(input=>({
      name:input.path,kind:'input' as const,base64:input.bytes.toString('base64'),view:inputViews?.get(input.path),
    }));
    const text=JSON.stringify({events,...(skillRead?{skillRead:{itemId:skillRead.itemId,target,sha256:skillRead.sha256}}:{}),response:execution.response,commands:execution.details?.commands ?? [],
      timeline:execution.details?.timeline,componentRuns:execution.componentRuns,documents});
    if (Buffer.byteLength(text)>detailLimit) {
      // Exceeding storage limits is an explicit evidence gap; never seal a truncated copy as complete.
      trace.complete=false;
    } else {
      io.publishTrial(id,undefined,text);
      trace.detailSha256=digest(text);
      trace.detailPath=detailPath(io,id);
    }
  }
  return trace;
}

function sealedDetails(io:EvaluationFiles, id:string, seal:string) {
  const file=detailPath(io, id);
  const {bytes}=io.readRegularBytes(file,Math.min(io.stat(file).size,detailLimit));
  if (digest(bytes)!==seal) throw replan();
  return bytes;
}

export function trialDetails(io:EvaluationFiles, trial:EvaluationTrial) {
  const seal=trial.trace?.detailSha256;
  if (!seal) return;
  return JSON.parse(sealedDetails(io, trial.trialId,seal).toString()) as NonNullable<SessionTurn['details']> & Pick<SessionTurn,'events'|'response'>;
}

export function trialArtifact(io:EvaluationFiles, trial:EvaluationTrial, item:EvaluationArtifact) {
  if (item.partial || !item.sha256 || !['changed','new'].includes(item.status)) return;
  const file=storedPath(io, trial.trialId,item.path);
  if (item.storedPath!==file) throw replan();
  const {bytes}=io.readRegularBytes(file,Math.min(item.bytes ?? 0,artifactLimit));
  if (bytes.length!==item.bytes || digest(bytes)!==item.sha256) throw replan();
  return bytes;
}

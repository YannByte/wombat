import {requireScorer} from '../ports/scorer.js';
import {CoreError,type RoleAttempt} from '@wombat/protocol/contracts';
import {digest,fingerprint,materialIndex,type ReviewFiles,type SessionDocument} from '@wombat/runtime';
import type {EvaluationStorage} from '../storage.js';
import {isUtf8} from 'node:buffer';
import {probeEvidence} from './evidence.js';
import {readEvaluation,type TrialReference} from './records.js';
import {reviewer} from './model-settings.js';
import {baselineKey,verifyReviewer,type EvaluationPorts} from './task-plan.js';
import {trialArtifact,trialDetails} from './task-files.js';
import {appendAttempts} from './verdict.js';
import type {PoolVerdict} from '../ports/scorer.js';
import {packDocuments} from './review-files.js';

type Trial=Pick<TrialReference,'evaluationId'|'runId'|'trialId'>;
type Comparison={
  pool:Trial[];excluded:{trial:Trial;reason:string}[];attempts:RoleAttempt[];
  verdict?:(PoolVerdict & {attemptId:string});
};

// The mapping and anonymous verdict are immutable. Only the caller can
// turn their evidence into a business decision.
function comparisonRecord(storage:EvaluationStorage,project:string,baseline:TrialReference,refs:Trial[]) {
  function resolve({comparisonId,comparison}:{comparisonId:string;comparison:Comparison}) {
    const {pool,excluded,attempts,verdict}=comparison;
    const preferred=verdict && pool.find((_,index)=>verdict.label==='delivery'+(index+1));
    if (pool.length>1 && (!preferred || !attempts.some(a=>a.attemptId===verdict?.attemptId && a.role==='comparator' && a.status==='accepted')) || pool.length<2 && verdict)
      throw new CoreError('CHANGE_UNVERIFIED','Invalid anonymous comparison mapping.');
    return {comparisonId,pool,excluded,attempts,preferred,reason:verdict?.reason};
  }
  const workspace=storage.files.open(project);
  const id=fingerprint(baseline);
  const seal=(comparison:Comparison)=>fingerprint({baseline,refs:refs.map(t=>fingerprint(t)).sort(),comparison});
  return {
    read() {
      const row=storage(workspace,db=>db.read('comparison',id));
      if (!row) return;
      const value=row.value as {comparisonId:string;comparison:Comparison};
      if (!value?.comparison || value.comparisonId!==seal(value.comparison))
        throw new CoreError('CHANGE_CONFLICT','The delivery comparison or trial pool changed.');
      return resolve(value);
    },
    save(comparison:Comparison) {
      const value={comparisonId:seal(comparison),comparison};
      storage(workspace,db=>db.save('comparison',id,value,0));
      return resolve(value);
    },
  };
}

export function readDeliveryComparison(storage:EvaluationStorage,project:string,baseline:TrialReference,refs:Trial[]) {
  const saved=comparisonRecord(storage,project,baseline,refs).read();
  if (!saved) throw new CoreError('CHANGE_UNVERIFIED','Missing delivery comparison.');
  return saved;
}

function identifying(text:string,markers:string[]) {
  const normalized=text.normalize('NFKC').toLowerCase();
  return markers.some(marker=>marker && normalized.includes(marker.toLowerCase())) ||
    /(?:\b(?:author|revision|trialid|candidate|baseline|composer|proposer)\b|作者[:：]|候选版本|基线版本|[\u200b-\u200f\u202a-\u202e\u2066-\u2069])/iu.test(normalized);
}

// The mapping stays local. Never send the trail, revision, grade or sequence
// to the reviewer. Frozen identities give a stable order after interruption.
export async function compareDeliveries(storage:EvaluationStorage,baseline:TrialReference,
    refs:Trial[],attempts:RoleAttempt[],ports:EvaluationPorts,signal:AbortSignal,checks?:string,instructions?:(poolSize:number)=>string) {
  const {plan,request}=readEvaluation(storage,ports.reviewPlanId??baseline.evaluationId);
  const record=comparisonRecord(storage,plan.project,baseline,refs);
  const sealed=record.read();
  if (sealed) return sealed;
  const bundle=ports.role?.(plan.reviewerAgent??plan.agent)?.bundleReview;
  const files:ReviewFiles={};
  const labels=new Map<string,Trial>();
  const outputs=new Map<string,string[]>();
  const excluded:{trial:Trial;reason:string}[]=[];
  const markers=[plan.project,plan.target,baseline.runId,baseline.trialId,baseline.evaluationId];
  const visible=[request.prompt,checks??''];
  let opaque=false;
  const frozen=new Map(plan.inputs.map(file=>[file.path,file.sha256]));
  const views=new Map<string,string>();
  const sorted=[...refs].sort((a,b)=>fingerprint(a).localeCompare(fingerprint(b)));
  const seen=new Set<string>();
  for (const ref of sorted) {
    const {plan:origin}=readEvaluation(storage,ref.evaluationId);
    markers.push(ref.trialId,ref.runId,ref.evaluationId,origin.revision??'',origin.changeId??'');
    if (ref.trialId===baseline.trialId || origin.parentRun?.kind!=='exploration' || origin.parentRun.id!==baseline.runId ||
        baselineKey(origin)!==baselineKey(plan) || !origin.probeOnly)
      throw new CoreError('CHANGE_CONFLICT','Only fresh composition trials can enter selection.');
    try {
      if (seen.has(ref.trialId)) throw new CoreError('CHANGE_CONFLICT','Duplicate trial.');
      seen.add(ref.trialId);
      const {trial}=probeEvidence(storage,ref,baseline);
      if (plan.criteria.some(c=>c.mandatory!==false && (
          trial.criteria.some(row=>row.criterionId===c.id && row.status==='fail' && row.evidence!=='content') ||
          c.kind!=='command' && trial.artifacts.some(a=>a.path===c.path && (a.partial || a.status==='unreadable' || a.status==='missing'))))) {
        excluded.push({trial:ref,reason:'MANDATORY_CHECK_FAILED'});
        continue;
      }
      const docs:SessionDocument[]=structuredClone(trialDetails(storage.files,trial)?.documents??[]);
      if (!bundle) for (const artifact of trial.artifacts) {
        if (artifact.partial || !['new','changed'].includes(artifact.status)) continue;
        const bytes=trialArtifact(storage.files,trial,artifact);
        if (bytes?.length) docs.push({kind:'output',name:artifact.path,base64:bytes.toString('base64')});
      }
      if (!docs.some(d=>d.kind==='output' && d.base64.length)) {
        excluded.push({trial:ref,reason:'MISSING_OUTPUT'});
        continue;
      }
      for (const doc of docs) {
        const bytes=Buffer.from(doc.base64,'base64');
        // Binary input is admitted only as a consistent text rendering of the frozen source.
        // A view never authorizes sending opaque outputs or their metadata to the comparator.
        if (!isUtf8(bytes) || bytes.includes(0)) {
          const sha=digest(bytes);
          if (doc.kind!=='input' || frozen.get(doc.name)!==sha || !doc.view?.trim() || doc.view.includes('\0') ||
              (views.has(sha) && views.get(sha)!==doc.view)) {
            opaque=true;
          } else {
            views.set(sha,doc.view);
            doc.base64=Buffer.from(doc.view).toString('base64');
            doc.name+='.txt';
            delete doc.view;
          }
        }
        doc.name=doc.name.split(/[\\/]/).at(-1)!;
        visible.push(doc.name,doc.view??'');
        if (!opaque) visible.push(Buffer.from(doc.base64,'base64').toString());
      }
      const label='delivery'+(labels.size+1);
      labels.set(label,ref);
      const {entries,texts}=packDocuments(files,label,docs);
      outputs.set(label,texts.filter(d=>d.kind==='output').map(d=>d.text));
      Object.assign(files,materialIndex(label,{documents:entries}));
    } catch (error) {
      if (!(error instanceof CoreError) || !['INVALID_ARGUMENT','CHANGE_UNVERIFIED','INVALID_RECORD'].includes(error.code)) throw error;
      excluded.push({trial:ref,reason:'EVIDENCE_UNAVAILABLE'});
    }
  }
  const pool=[...labels.values()];
  if (pool.length<2) return record.save({pool,excluded,attempts});
  if (opaque || visible.some(text=>identifying(text,markers))) return {gap:'ANONYMITY_UNAVAILABLE'} as const;
  const binding=await verifyReviewer(plan,ports,signal);
  if (!binding.session.reviewFiles) return {gap:'ANONYMITY_UNAVAILABLE'} as const;
  // Invalid output retries are scoped to this dispatch. Explicit resume keeps
  // the full audit history and spends only the remaining session budget.
  const batch:RoleAttempt[]=[];
  try {
    const verdict=await requireScorer(ports.scorer,'reviewPool')({...binding,...reviewer(plan),signal,
      timeoutMs:plan.trialTimeoutMs,reserveSession:ports.reserveSession,materials:files},request.prompt,[...labels.keys()],batch,checks,instructions?.(pool.length));
    const checked=appendAttempts(attempts,batch,'comparator');
    const accepted=batch.filter(call=>call.status==='accepted');
    const call=accepted[0];
    if (signal.aborted || !verdict || accepted.length!==1 || call.agent!==binding.agent ||
        call.model!==reviewer(plan).model || !verdict.reason?.trim() || verdict.label===verdict.alternative ||
        !verdict.quote?.trim() || !outputs.get(verdict.label)?.some(text=>text.includes(verdict.quote)) ||
        !verdict.alternativeQuote?.trim() || !outputs.get(verdict.alternative)?.some(text=>text.includes(verdict.alternativeQuote))) return;
    return record.save({pool,excluded,attempts:checked,verdict:{...verdict,attemptId:call.attemptId}});
  } finally { attempts.push(...batch); }
}

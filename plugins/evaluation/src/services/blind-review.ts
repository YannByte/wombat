import {hostTask,type HandoffFiles} from '@wombat/runtime';
import {readEvaluation,selectRun} from './records.js';
import {referencedBaseline} from './task-plan.js';
import {reviewMaterials} from './review-input.js';
import type {BlindInput} from '../ports/scorer.js';
import {requireScorer} from '../ports/scorer.js';
import {randomInt} from 'node:crypto';
import {InputPending,digest,fingerprint,object,type RecordStore} from '@wombat/runtime';
import {type EvaluationStorage} from '../storage.js';
import type {EvaluationPlan,EvaluationRun,EvaluationTrial} from '../contracts.js';
import type {BlindJudgment,BlindScorer} from '../ports/scorer.js';
import type {CallContext} from '@wombat/runtime';

type BlindReview=NonNullable<EvaluationRun['blind']>;
import {appendAttempts} from './verdict.js';
import {CoreError} from '@wombat/runtime/contracts';
type Materials=ReturnType<typeof import('./review-input.js').reviewMaterials> & {otherPlan?:EvaluationPlan};

// Only plain, unlabeled text is eligible. Do not try to scrub a document with known identifying material.
function anonymous(text: string, record: Materials): boolean {
  const { plan } = record;
  const markers = [plan.project, plan.target, plan.revision, plan.changeId, plan.evaluationId, plan.blind?.path,
    record.otherPlan?.revision,record.otherPlan?.changeId,record.otherPlan?.evaluationId];
  const normalized = text.normalize('NFKC').toLowerCase();
  return !markers.some(marker => marker && normalized.includes(marker.toLowerCase())) &&
    !/(?:baseline|candidate|invariant|domain-specific|proposer|composer|grader|trialid|revision|author|基线|候选|组合版|提案|作者|版本|[\\/]|@|<!--|^---|\b[a-f0-9]{16,}\b|[\u200b-\u200f\u202a-\u202e\u2066-\u2069])/imu.test(normalized);
}

function reveal(judgments:BlindJudgment[],swap:boolean):BlindReview['results'] {
  return judgments.map(item=>({...item,
    favored:item.preference==='tie'?'tie':(item.preference==='A')===swap?'candidate':'baseline'}));
}

export function verifiedMapping(db:RecordStore,review:BlindReview,trialIds:string[]) {
  if (!review.seal) return !!review.gap && !review.results?.length;
  const value=db.read('blind',review.seal)?.value;
  if (!object(value) || digest(JSON.stringify(value))!==review.seal || value.version!==1 ||
      typeof value.swap!=='boolean' || !Array.isArray(value.trialIds) || fingerprint(value.trialIds)!==fingerprint(trialIds) ||
      !Array.isArray(value.judgments) || !value.judgments.length || !Array.isArray(review.results)) return false;
  return fingerprint(reveal(value.judgments,value.swap))===fingerprint(review.results);
}

export async function reviewPair(storage:EvaluationStorage,scorer:Partial<BlindScorer>,context:CallContext,
  record:Materials,run:Pick<EvaluationRun,'attempts'>,base:EvaluationTrial,candidate:EvaluationTrial):Promise<BlindReview> {
  const { path: name, dimensions } = record.plan.blind!;
  const first = record.reviewText(base.trialId, base.artifacts, name);
  const second = record.reviewText(candidate.trialId, candidate.artifacts, name);
  if (!first || !second || ![first, second, record.request.prompt, ...dimensions].every(text => anonymous(text, record))) {
    return { gap: 'ANONYMITY_UNAVAILABLE', results: [] };
  }
  const swap = randomInt(2) === 1;
  const A = swap ? second : first, B = swap ? first : second;
  const previous=run.attempts??[];
  const verdict=await requireScorer(scorer,'blindReview')(context,{task:record.request.prompt,dimensions:[...dimensions],A,B},structuredClone(previous));
  const judgments=structuredClone(verdict.judgments);
  if (judgments && (!Array.isArray(judgments) || judgments.length!==dimensions.length || judgments.some((row,i)=>
    row.dimension!==dimensions[i] || !['A','B','tie'].includes(row.preference) || !row.reason?.trim() ||
    !row.quoteA?.trim() || !row.quoteB?.trim() || !A.includes(row.quoteA) || !B.includes(row.quoteB))))
    throw new CoreError('CHANGE_UNVERIFIED','Blind verdict does not match the reviewed pair.');
  const attempts=run.attempts=appendAttempts(previous,verdict.attempts,'comparator');
  if (verdict.pending) throw new InputPending();
  if (!judgments) return {gap:attempts.at(-1)?.reason??'COMPARISON_UNAVAILABLE',results:[]};
  const sealed={version:1,trialIds:[base.trialId,candidate.trialId],swap,attempt:attempts.at(-1),judgments};
  const seal=digest(JSON.stringify(sealed));
  storage(storage.files.open(record.plan.project),db=>{
    if (!db.read('blind',seal)) db.save('blind',seal,sealed,0);
  });
  return {seal,results:reveal(judgments,swap)};
}

// A host can inspect approved artifacts but cannot establish a blind, independent run.
export function hostComparison(storage:EvaluationStorage,files:HandoffFiles,project:string,evaluationId:string,runId:string,
  comparator:(input:BlindInput)=>{contract:string;accept:(value:unknown)=>BlindJudgment[]|undefined},reply?:unknown){
  const record=readEvaluation(storage,evaluationId),{plan}=record;
  const run=selectRun(record,runId);
  if(plan.project!==storage.files.projectRoot(project)||!plan.blind||plan.mode!=='compare'||run?.status!=='completed')
    throw new CoreError('CHANGE_CONFLICT','Select the authorized completed comparison.');
  const latest=(id:string)=>{
    const trial=run.trials.findLast(t=>t.specId===id);
    return trial?.status==='completed'?trial:undefined;
  };
  const base=plan.baseline?referencedBaseline(storage,plan):latest('baseline');
  const candidate=latest('candidate');
  if(!base||!candidate)throw new CoreError('CHANGE_UNVERIFIED','The pair is incomplete.');
  const materials=reviewMaterials(storage.files,record,candidate,base);
  const {path,dimensions}=plan.blind;
  const A=materials.reviewText(base.trialId,base.artifacts,path);
  const B=materials.reviewText(candidate.trialId,candidate.artifacts,path);
  if(!A||!B)throw new CoreError('CHANGE_UNVERIFIED','Review text is unavailable.');
  const task=record.request.prompt;
  const limitations=['HOST_INDEPENDENCE_UNVERIFIED','NON_BLIND_ADVISORY_REVIEW'];
  if(![A,B,task,...dimensions].every(text=>anonymous(text,materials)))limitations.push('ANONYMITY_UNAVAILABLE');
  const data={task,A,B,dimensions:[...dimensions]};
  const {contract,accept}=comparator(data);
  const identity={evaluationId,runId,revision:plan.revision,trials:[base.trialId,candidate.trialId]};
  const result=hostTask(storage,files,plan.project,{role:'comparator',contract,data,identity,evidence:['A','B'],
    accept:value=>{
      const judgments=accept(value);
      if(judgments)return {...identity,judgments,limitations};
    }},reply);
  return {...result,limitations};
}

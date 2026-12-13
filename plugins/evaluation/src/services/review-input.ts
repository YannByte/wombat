import {CoreError,type EvaluationTrial} from '@wombat/protocol/contracts';
import type {EvaluationFiles} from '../storage.js';
import type {EvaluationRecord} from './records.js';
import {priorOutputs,reviewEvidence} from './review-files.js';
import {reviewText} from './task-files.js';

// Capture the approved identities before handing a trial to an evaluator.
export function reviewMaterials(io:EvaluationFiles,{plan,request}:EvaluationRecord,trial:EvaluationTrial,baseline?:EvaluationTrial) {
  const current=structuredClone(trial);
  const prior=baseline && structuredClone(baseline);
  const reject=():never=>{throw new CoreError('CHANGE_UNVERIFIED','Evidence outside the selected review.');};
  return {
    plan:structuredClone(plan),request:{prompt:request.prompt},
    reviewText(id:string,_artifacts:EvaluationTrial['artifacts'],name:string) {
      const item=id===current.trialId?current:id===prior?.trialId?prior:undefined;
      if (!item||!item.artifacts.some(a=>a.path===name)) return reject();
      return reviewText(io,id,item.artifacts,name);
    },
    reviewEvidence(selected:Pick<EvaluationTrial,'trialId'>,prefix:string,bundle?:boolean) {
      if (selected.trialId!==current.trialId||prefix!=='trial') return reject();
      return reviewEvidence(io,current,prefix,bundle);
    },
    priorOutputs(selected:Pick<EvaluationTrial,'trialId'>,bundle:boolean) {
      if (!prior||selected.trialId!==prior.trialId) return reject();
      return priorOutputs(io,prior,bundle);
    },
  };
}

import {CoreError} from '@wombat/protocol/contracts';
import {fingerprint} from '@wombat/runtime';
import type {WorkspaceService} from '@wombat/workspace';
import type {EvaluationStorage} from '../storage.js';
import * as evidence from './evidence.js';

function capture<T>(read:()=>T):T|CoreError {
  try {return read();}
  catch (error) {
    if (!(error instanceof CoreError) || error.code==='WORKSPACE_BUSY') throw error;
    return error;
  }
}

export function lessonTrials(transaction:EvaluationStorage,requested:string,
  requirements:ReturnType<WorkspaceService['lessonRequirements']>) {
  const io=transaction.files;
  const trialEvidence=evidence.trialEvidence.bind(null,transaction);
  const contrastTrials=evidence.contrastTrials.bind(null,transaction);
  const project=io.projectRoot(requested);
  const trials=new Map<string,ReturnType<typeof trialEvidence>|CoreError>();
  const comparisons=new Map<string,ReturnType<typeof contrastTrials>['comparisons']|CoreError>();
  const local=(id:string)=>{
    if (io.locate(id)?.project!==project)
      throw new CoreError('INVALID_ARGUMENT','Select evidence from the same workspace.');
  };
  for (const item of requirements) {
    const {verification,holdout}=item;
    for (const ref of [verification,holdout?.control,holdout?.treatment]) {
      if (!ref || trials.has(fingerprint(ref))) continue;
      trials.set(fingerprint(ref),capture(()=>{local(ref.evaluationId);return trialEvidence(ref);}));
    }
    if (holdout) {
      const {control,treatment}=holdout;
      comparisons.set(fingerprint({control,treatment}),capture(()=>{
        local(control.evaluationId);
        local(treatment.evaluationId);
        return contrastTrials(control,treatment).comparisons;
      }));
    }
  }
  return {trials,comparisons};
}

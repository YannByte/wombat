import {CoreError} from '@wombat/protocol/shared';
import type { RoleAttempt, EvaluationArtifact, EvaluationCriterionResult, EvaluationPlan, EvaluationRun, EvaluationTrial } from '@wombat/protocol/contracts';
import type {CallContext} from '@wombat/runtime';
import type { TaskExecution } from './execution.js';

type Evidence=typeof import('../services/review-files.js');
export interface ReviewInput {
  criteria:readonly Extract<EvaluationPlan['criteria'][number],{kind:'content'}>[];
  prompt:string;
  stage:'initial'|'followup'|'conflict';
  locations:readonly {id:string;quote?:string}[];
  reviewText(path:string):string|undefined;
  reviewEvidence():ReturnType<Evidence['reviewEvidence']>|undefined;
  priorOutputs():ReturnType<Evidence['priorOutputs']>|undefined;
}
export type ReviewSample=Pick<EvaluationTrial,'specId'|'criteria'|'attempts'>;
export type ContentVerdict={criteria:EvaluationCriterionResult[];attempts:RoleAttempt[];pending?:true};
export type BlindVerdict={judgments?:BlindJudgment[];attempts:RoleAttempt[];pending?:true};
export type BlindInput={task:string;dimensions:string[];A:string;B:string};
export type BlindJudgment=Omit<NonNullable<EvaluationRun['blind']>['results'][number],'favored'>;
export type PoolVerdict={label:string;reason:string;alternative:string;quote:string;alternativeQuote:string};
export interface DeterministicScorer {
  judge(criteria:Readonly<EvaluationPlan['criteria']>,execution:Readonly<TaskExecution>,artifacts:readonly Omit<EvaluationArtifact,'storedPath'>[]):EvaluationCriterionResult[];
}
export interface ContentScorer {
  grade(context:CallContext,input:ReviewInput,trial:Readonly<ReviewSample>,baseline?:Readonly<ReviewSample>):Promise<ContentVerdict>;
}
export interface BlindScorer {
  reviewPool(context:CallContext,task:string,labels:readonly string[],attempts:RoleAttempt[],checks?:string,instructions?:string):Promise<PoolVerdict|undefined>;
  blindReview(context:CallContext,input:BlindInput,attempts:readonly RoleAttempt[]):Promise<BlindVerdict>;
}

type Capabilities=DeterministicScorer & ContentScorer & BlindScorer;
export type ScoringPorts=Partial<Capabilities>;
export function requireScorer<K extends keyof Capabilities>(ports:ScoringPorts,key:K):Capabilities[K] {
  const score=ports[key];
  if (!score) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing scoring capability: '+key);
  return score;
}

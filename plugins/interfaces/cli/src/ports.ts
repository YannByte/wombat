import type {AgentId,HarnessResult,OperationInput} from '@wombat/protocol';
import type {RunContext} from '@wombat/runtime';
import type {HumanReviewService} from '@wombat/evaluation';
import type {MaintenanceRequest,MaintenanceResult} from '@wombat/maintenance';

export type Command=keyof typeof import('./commands/routes.js').taskValues;
export type Options={
  reuseBaseline?:Extract<HarnessResult,{kind:'exploration'}>['baseline'];mode?:string;direction?:string;reuse?:string;taskId?:string;correction?:string;preserve?:string;method?:string; issue?:{diagnosisId:string;issueId:string}; finding?:{checkId:string;findingId:string};
  project:string; value?:string; agent?:string; model?:string; caseId?:string; suite?:string; paths?:string[];
  improverAgent?:string;reviewerAgent?:string;improverSpeed?:string;reviewerSpeed?:string;
  effort?:string;reviewerEffort?:string;improverEffort?:string;speed?:string;
  improverSource?:string; improverModel?:string; reviewerModel?:string; steps?:number; domain?:string; category?:string; strategy?:'sequential'|'parallel'; sessions?:number; repetitions?:number; trialTimeoutMs?:number; timeoutMs?:number;
  stepBudgetMs?:number; continueToken?:string; runId?:string; evaluationId?:string; assessmentId?:string; revision?:string; activationVersion?:number;
};


export type TaskReply =
  | {kind:'result';value:HarnessResult;replay?:boolean}
  | {kind:'waiting';reason:'model'|'roleModel'|'select'|'staticOnly';agent?:AgentId;data?:unknown}
  | {kind:'repair';record:Extract<HarnessResult,{kind:'improvement'}>;findingId:string;review?:Extract<HarnessResult,{kind:'change'}>};
export type CatalogReply =
  | {kind:'result';value:HarnessResult}
  | {kind:'record';data:unknown;label:string|{state:string;count:number}|{left:string;right:string}|{execution:string;passRate:number|null};waiting?:boolean};
type Query = Partial<Pick<RunContext,'progress'|'step'|'signal'>>;
type Async<F> = F extends (...args:infer A)=>infer R ? (...args:A)=>Promise<Awaited<R>> : never;
type Evaluation = typeof import('@wombat/evaluation');
type Improvement = typeof import('@wombat/improvement');
export interface Operations {
  request(input:OperationInput,options:Query):Promise<HarnessResult>;
  task(command:Command,options:Options,query:Query):Promise<TaskReply>;
  catalog(command:string,args:string[],fields:Map<string,string[]>,flags:Set<string>,signal:AbortSignal):Promise<CatalogReply>;
  reviewInput:Async<HumanReviewService['reviewInput']>;
  saveHumanReview:Async<HumanReviewService['saveHumanReview']>;
  maintenance(request:MaintenanceRequest,signal:AbortSignal):Promise<MaintenanceResult>;
  facts:Pick<Evaluation,'executionStatus'|'reviewer'|'evaluationBudget'|'outcomes'> & Pick<Improvement,'improverProfile'|'improvementBudget'>;
}
export interface Terminal {
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
  stderr: NodeJS.WriteStream;
  signal: AbortSignal;
  operations:Operations;
}

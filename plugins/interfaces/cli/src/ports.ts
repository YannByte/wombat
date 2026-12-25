import type {AgentId,HarnessResult,OperationInput} from './contracts.js';
import type {RunContext} from '@wombat/runtime';
import type {HumanReviewService} from '@wombat/evaluation';
import type {MaintenanceRequest,MaintenanceResult} from '@wombat/maintenance';

export type Command=keyof typeof import('./commands/routes.js').taskValues;
export type Reference=
  | {kind:'D';id:string;checkId:string;position?:number;issueId?:string;findingId?:string}
  | {kind:'R';id:string;runId?:string}
  | {kind:'C';id:string;revision:string;activationVersion:number;report?:{id:string;runId?:string};treeSha256?:string;verification?:Extract<HarnessResult,{kind:'change'}>['verification']}
  | {kind:'U';id:string};
export type Preview={kind:'preview';data:Record<string,unknown>};
export type Options={
  dryRun?:boolean;reviewedTreeSha256?:string;
  reuseBaseline?:Extract<HarnessResult,{kind:'exploration'}>['baseline'];mode?:string;direction?:string;reuse?:string;taskId?:string;correction?:string;preserve?:string;method?:string; issue?:{diagnosisId:string;issueId:string}; finding?:{checkId:string;findingId:string};
  project:string; value?:string; agent?:string; model?:string; caseId?:string; suite?:string; paths?:string[];
  improverAgent?:string;reviewerAgent?:string;improverSpeed?:string;reviewerSpeed?:string;
  effort?:string;reviewerEffort?:string;improverEffort?:string;speed?:string;
  improverSource?:string; improverModel?:string; reviewerModel?:string; steps?:number; domain?:string; category?:string; strategy?:'sequential'|'parallel'; sessions?:number; repetitions?:number; trialTimeoutMs?:number; timeoutMs?:number;
  stepBudgetMs?:number; continueToken?:string; runId?:string; evaluationId?:string; assessmentId?:string; revision?:string; activationVersion?:number;
};


export type TaskReply = Preview
  | {kind:'result';value:HarnessResult;replay?:boolean}
  | {kind:'waiting';reason:'agent'|'model'|'roleModel'|'select'|'staticOnly';agent?:AgentId;data?:unknown}
  | {kind:'repair';record:Extract<HarnessResult,{kind:'improvement'}>;findingId:string;review?:Extract<HarnessResult,{kind:'change'}>};
export type CatalogReply = Preview
  | {kind:'result';value:HarnessResult}
  | {kind:'record';subject?:{changeId:string;revision:string;id:string;runId?:string};review?:Extract<HarnessResult,{kind:'change'}>;data:unknown;label:string|{state:string;count:number}|{left:string;right:string}|{execution:string;passRate:number|null};waiting?:boolean};
export type Query = Partial<Pick<RunContext,'progress'|'step'|'signal'>>&{completedOnly?:boolean};
type Async<F> = F extends (...args:infer A)=>infer R ? (...args:A)=>Promise<Awaited<R>> : never;
export type Result<T> = {
  status: 'completed' | 'in_progress' | 'waiting' | 'failed' | 'blocked' | 'partial';
  summary: string;
  data?: T;
  next?: { operation: string; id?:string; continueToken?: string; runId?:string; arguments?:string[]; requiredInputs?:string[] };
};
type Workspace = typeof import('@wombat/workspace');
type Evaluation = typeof import('@wombat/evaluation');
type Improvement = typeof import('@wombat/improvement');
type Investigation={role:'trace'|'diagnoser'}|{role:'triage';others:string[]}|{role:'consolidator';others:string[];layer:string};
type Review={project:string;reply?:unknown}&(
  {kind:'eval';id:string;runId:string}|
  {kind:'diagnose';id:string;execution:string;stage:Investigation;agent:AgentId}|
  {kind:'reflection';request:Extract<OperationInput,{action:'reflection'}>});
export type TrialOutput=Awaited<ReturnType<Evaluation['instructionTrial']>>|{records:ReturnType<Evaluation['trialSearch']>};
export interface Operations {
  verification:ReturnType<Improvement['verificationService']>;
  home?(cwd:string,selection?:string):{project:string;latest?:{id:string;total:number}}|undefined;
  trial(verb:'preview'|'start'|'next'|'status'|'cancel'|'find',body:Record<string,unknown>,signal:AbortSignal):Promise<TrialOutput>;
  review(input:Review,signal:AbortSignal):Promise<Record<string,unknown>>;
  references?:{
    remember(project:string,references:Reference[]):string[];
    resolve(project:string,ref:string):Reference;
  };
  validateRequest(input:unknown):input is OperationInput;
  request(input:OperationInput,options:Query):Promise<HarnessResult>;
  withRequests<T>(query:Query,invoke:(scope:{
    call(input:OperationInput):Promise<HarnessResult>;
    lookupPlan(id:string):Promise<{project:string}>;
  })=>Promise<T>):Promise<T>;
  projectRoot(project:string):string;
  saveSnapshot(project:string,html:string):string;
  material(project:string,path:string,optional?:boolean):string|null;
  suiteCases(project:string,id:string):string[];
  previewRepair?(source:{project:string;checkId:string;findingId:string},signal:AbortSignal):Promise<string|undefined>;
  previewDiagnosis(input:Extract<OperationInput,{action:'diagnose'}>):Record<string,unknown>;
  previewComparison(criteria:Parameters<Evaluation['previewComparison']>[0],signal:AbortSignal):Promise<number>;
  previewSuite(input:import('@wombat/evaluation').SuitePreviewInput,signal:AbortSignal):Promise<ReturnType<Evaluation['previewSuite']>>;
  checkPreview():void;
  currentAgent():AgentId|undefined;
  isAgent(id:string):id is AgentId;
  supportsTaskExecution(id:AgentId):boolean;
  instructionTarget(id:AgentId):string;
  reviewInput:Async<HumanReviewService['reviewInput']>;
  saveHumanReview:Async<HumanReviewService['saveHumanReview']>;
  maintenance(request:MaintenanceRequest,signal:AbortSignal):Promise<MaintenanceResult>;
  report(input:{project:string;id:string;runId?:string;sections?:readonly string[]},
    call:(request:OperationInput)=>Promise<HarnessResult>):Promise<Omit<Extract<CatalogReply,{kind:'record'}>,'kind'>>;
  facts:Pick<Evaluation,'uuid'|'suiteDiff'|'suiteRows'|'executionStatus'|'reviewer'|'evaluationBudget'|'outcomes'> & Pick<Workspace,'matchingCases'|'changeDiff'|'definition'|'validateCriterion'> & Pick<typeof import('@wombat/runtime'),'digest'|'scopedId'> & Pick<Improvement,'improverProfile'|'improvementBudget'|'proposalBudget'>;
}
export interface Terminal {
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
  stderr: NodeJS.WriteStream;
  signal: AbortSignal;
  operations:Operations;
}

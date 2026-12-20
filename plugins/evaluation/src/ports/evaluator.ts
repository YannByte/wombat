import {CoreError} from '@wombat/protocol/shared';
import type {EvaluationPlan,SuiteResult,SuiteRow} from '@wombat/protocol/contracts';

export type CasePurpose='improve'|'preserve'|'observe';
export type CaseOutcome='improved'|'regressed'|'unchanged'|'incomparable'|'unconfirmed';

export type Sample={
  preference?:'win'|'loss'|'tie'|'unconfirmed';
  caseId:string;revision:string;purpose:CasePurpose;repetition:number;repetitions:number;
  metric:SuiteRow['metric'];threshold:number;before?:number;after?:number;
  failure?:boolean;regression?:boolean;gap?:string;incomparable?:boolean;
};

export type ReviewPolicy=EvaluationPlan['reviewPolicy'];
export type TaskDesign={
  variants:('baseline'|'candidate')[];
  content:boolean;
  blind:boolean;
  reviewPolicy:ReviewPolicy;
};
export type SuiteDesign={
  models:string[];
  pairing:'model'|'harness'|'single';
  reduction:SuiteResult['reduction'];
};
type CaseOptions=Pick<SuiteRow,'purpose'|'threshold'|'repetitions'>;

// Read-only design inputs omit authorized files, session handles and storage.
export interface Evaluator {
  task(input:Readonly<{mode:EvaluationPlan['mode'];reuseBaseline:boolean;probe:boolean;content:boolean;blind:boolean}>):TaskDesign;
  suite(input:Readonly<{mode:SuiteResult['mode'];change:boolean;model?:string;baselineModel?:string;candidateModel?:string}>):SuiteDesign;
  case(input:Readonly<Partial<CaseOptions> & {mode:SuiteResult['mode'];caseType:SuiteRow['caseType']}>):CaseOptions & Pick<SuiteRow,'metric'>;
  summarize(samples:Sample[],reduction:SuiteResult['reduction']):NonNullable<SuiteResult['summary']>;
}

export function requireEvaluator(method:Evaluator|undefined):Evaluator {
  if (!method) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing evaluation method.');
  return method;
}

import type {EvaluationRun,SkillEvaluation,SuiteResult} from './generated/harness-response.js';
type Side={label:string;body:string;quotes?:string[]};
type Card={blindReview?:boolean;sides?:Side[];stats?:SkillEvaluation['stats'];revision?:string;parents?:string[];round?:number;title:string;status:string;body?:string;evidence:string;diff?:string;approval?:string;blind?:string};
export type ReviewReportModel={subject?:'task'|'exploration';mode?:SuiteResult['mode'];title:string;createdAt:string;scope:string;usage?:EvaluationRun['usage'];cards:Card[];stats?:SkillEvaluation['stats'];
  passed:number;total:number;truncated:boolean};
export type ReportRendererPort=(model:ReviewReportModel)=>string;

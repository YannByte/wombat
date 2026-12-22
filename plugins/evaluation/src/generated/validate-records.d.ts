import type * as Model from './result.js';
import type {Command} from './command.js';
export function isEvaluationPlan(value: unknown): value is Model.EvaluationPlan;
export function isEvaluationRun(value: unknown): value is Model.EvaluationRun;
export function isAssessmentResult(value: unknown): value is Model.AssessmentResult;
export function isSkillEvaluation(value: unknown): value is Model.SkillEvaluation;
export function isSuiteResult(value: unknown): value is Model.SuiteResult;
export function isCaseResult(value: unknown): value is Model.CaseResult;
export function isPlanRequest(value: unknown): value is Extract<Command,{action:'evaluation_plan'}>;

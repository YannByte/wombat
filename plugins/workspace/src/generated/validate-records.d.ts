import type * as Model from './result.js';
import type {Command} from './command.js';
export function isEvaluationCase(value: unknown): value is Model.EvaluationCase;
export function isCaseResult(value: unknown): value is Model.CaseResult;
export function isTaskResult(value: unknown): value is Model.TaskResult;
export function isLessonRevision(value: unknown): value is Model.LessonRevision;

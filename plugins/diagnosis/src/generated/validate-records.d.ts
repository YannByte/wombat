import type * as Model from './result.js';
import type {Command} from './command.js';
export function isCheckResult(value: unknown): value is Model.CheckResult;
export function isCheckQuery(value: unknown): value is Extract<Command,{action:'check'}>;
export function isDiagnosisResult(value: unknown): value is Model.DiagnosisResult;

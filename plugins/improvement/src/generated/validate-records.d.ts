import type * as Model from './result.js';
import type {Command} from './command.js';
export function isImprovementPlan(value: unknown): value is Model.ImprovementPlan;
export function isImprovementResult(value: unknown): value is Model.ImprovementResult;
export function isReflectionResult(value: unknown): value is Model.ReflectionResult;
export function isExplorationResult(value: unknown): value is Model.ExplorationResult;
export function isDeliverySelection(value: unknown): value is Model.DeliverySelection;

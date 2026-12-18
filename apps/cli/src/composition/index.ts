import type { OperationInput } from '@wombat/protocol';
export { reviewInput, saveHumanReview, type HumanReview } from './review.js';
export { workspaceCommand,summarize,present, type Command } from './entry.js';
export type { Result } from '@wombat/runtime';
export { registeredOperations } from './harness.js';
export type { ReportRendererPort, ReviewReportModel } from './report.js';
import type { QueryOptions } from './query-options.js';

export async function requestHarness(request: OperationInput, query: QueryOptions) {
  return (await import('./harness.js')).runHarness(request, query);
}
export {catalog} from './catalog.js';

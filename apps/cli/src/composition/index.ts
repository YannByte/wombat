import type { AgentRequest } from '@wombat/protocol';
export { reviewInput, saveHumanReview, type HumanReview } from './review.js';
export { workspaceCommand, type Command } from './entry.js';
export { readApproval, decideApproval } from './approval.js';
export type { Result } from '@wombat/runtime';
export { publicOperations } from './harness.js';
export type { ReportRendererPort, ReviewReportModel } from './report.js';
export { discoverWombatSkill } from '@wombat/agents';
export { skillCapabilities, skillRuntimeChecks } from '../infra/skill-runtime.js';
export { checkInstallation } from './installation.js';
import type { QueryOptions } from './query-options.js';

export async function requestHarness(request: Extract<AgentRequest, { method: 'harness' }>['params'], query: QueryOptions) {
  return (await import('./harness.js')).runHarness(request, query);
}

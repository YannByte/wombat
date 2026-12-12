export type {ReportRendererPort,ReviewReportModel} from "./application/report.js";
export { discoverWombatSkill } from './hosts/codex/index.js';
export { skillCapabilities, skillRuntimeChecks } from './infra/skill-runtime.js';
export { checkInstallation } from './application/installation.js';

import type { AgentRequest } from '@wombat/protocol';
import type { QueryOptions } from './query-options.js';

export async function requestHarness(request: Extract<AgentRequest, { method: 'harness' }>['params'], query: QueryOptions) {
  return (await import('./application/harness.js')).runHarness(request, query);
}

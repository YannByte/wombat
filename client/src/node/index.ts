export { binaryPath as resolveCoreBinary } from './core.js';
export { discoverWombatSkill } from './codex/skills.js';
export { skillCapabilities, skillRuntimeChecks } from './skill-runtime.js';
export { checkInstallation } from './setup.js';

export async function requestHarness(request: Extract<import('../generated/agent-request.js').Request, { method: 'harness' }>['params'], query: import('../client.js').QueryOptions) {
  return (await import('./harness.js')).runHarness(request, query);
}

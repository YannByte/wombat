import type { WorkspaceAgentProvider } from './agent.js';
import type { ReadProvider, SessionProvider, SkillDiscovery } from '@wombat/runtime';

export interface AgentCapabilities extends WorkspaceAgentProvider {
  login?(home: string, cwd: string, signal: AbortSignal): Promise<NonNullable<import('../contracts.js').AgentList['agents'][number]['login']>>;
  version?(home: string, cwd: string, signal: AbortSignal): Promise<string>;
  models?(home: string, cwd: string, signal: AbortSignal): Promise<import('../contracts.js').ModelList['models']>;
  readOnly?: ReadProvider;
  sessions?: SessionProvider;
  skill?: SkillDiscovery;
}

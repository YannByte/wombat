import type { WorkspaceAgentProvider } from '@wombat/workspace';
import type { ReadProvider, SessionProvider, SkillDiscovery } from '@wombat/runtime';

export interface AgentCapabilities extends WorkspaceAgentProvider {
  login?(home: string, cwd: string, signal: AbortSignal): Promise<NonNullable<import('@wombat/protocol/contracts').AgentList['agents'][number]['login']>>;
  version?(home: string, cwd: string, signal: AbortSignal): Promise<string>;
  models?(home: string, cwd: string, signal: AbortSignal): Promise<import('@wombat/protocol/contracts').ModelList['models']>;
  readOnly?: ReadProvider;
  sessions?: SessionProvider;
  skill?: SkillDiscovery;
}

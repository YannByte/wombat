import type { WorkspaceAgentProvider } from '@wombat/workspace';
import type { ReadProvider, SessionProvider, SkillDiscovery } from '@wombat/runtime';

export interface AgentCapabilities extends WorkspaceAgentProvider {
  version?(home: string, cwd: string, signal: AbortSignal): Promise<string>;
  models?(home: string, cwd: string, signal: AbortSignal): Promise<import('@wombat/protocol/contracts').ModelList['models']>;
  readOnly?: ReadProvider;
  sessions?: SessionProvider;
  skill?: SkillDiscovery;
}

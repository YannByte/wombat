import { CoreError } from '@wombat/protocol';
import type { Agent } from '@wombat/workspace';
import { workspaceAgentsPlugin } from '@wombat/workspace';
import { sessionsFor, readSessionsFor } from '@wombat/runtime';
import { listAgents, modelsFor, type AgentCapabilities } from '@wombat/agent-support';
import { codexPlugin } from '@wombat/agent-codex';
import { claudeCodePlugin } from '@wombat/agent-claude-code';
import { dshPlugin } from '@wombat/agent-dsh';
import { antigravityPlugin } from '@wombat/agent-antigravity';

export { sessionsFor, readSessionsFor, listAgents, modelsFor };

export const providers = {
  codex: codexPlugin,
  'claude-code': claudeCodePlugin,
  dsh: dshPlugin,
  antigravity: antigravityPlugin,
};

export type BuiltinAgent = keyof typeof providers;

export const isAgent = (id: string): id is Agent => Object.hasOwn(providers, id);

export function currentAgent(): Agent | undefined {
  const current = Object.values(providers).filter(plugin => 'isCurrent' in plugin && plugin.isCurrent());
  return current.length === 1 ? current[0].product : undefined;
}

export const layouts = Object.values(providers).map(plugin => plugin.layout);

export function supportsTaskExecution(agent: Agent): boolean {
  return Object.hasOwn(providers, agent) ? providers[agent].canExecute : false;
}

export function workspaceAgents(ids: readonly Agent[], registry: Partial<typeof providers> = providers) {
  const selected = ids.map(id => {
    const plugin = registry[id];
    if (!plugin) throw new CoreError('CAPABILITY_UNAVAILABLE', 'Missing agent plugin: ' + id);
    return plugin;
  });
  return [...selected, workspaceAgentsPlugin(selected)];
}

export function agentCapabilities(ctx: Record<string, unknown>, id: Agent): AgentCapabilities {
  return ctx[`agent.${id}`] as AgentCapabilities;
}

import { defineComponent } from 'cordis';
import type { ComponentFile } from '@wombat/workspace';
import {pythonSyntax} from '@wombat/agent-support';
import type {AgentCapabilities} from '@wombat/workspace';
import { antigravitySource } from './source.js';
import { antigravityRuleImports, antigravityStaticAdapter } from './static.js';
import {
  antigravityLogin, antigravityModels, antigravityReadSessions,
  antigravitySessions, antigravityVersion,
} from './session.js';

function antigravityComponent(name: string): ComponentFile | undefined {
  if (name === '.agents/hooks.json') {
    return { components: ['hook'], trial: 'unsupported' };
  }
  return undefined;
}

const antigravity: AgentCapabilities = {
  id: 'antigravity',
  static: antigravityStaticAdapter,
  source: antigravitySource,
  login: antigravityLogin,
  version: antigravityVersion,
  models: antigravityModels,
  readOnly: antigravityReadSessions,
  sessions: antigravitySessions,
};

export const antigravityPlugin = defineComponent({
  name: 'agent.antigravity',
  isCurrent: () => Boolean(process.env.ANTIGRAVITY_AGENT || process.env.ANTIGRAVITY_CONVERSATION_ID),
  revision: 4,
  product: antigravity.id,
  layout: {
    product: antigravity.id,
    pythonSyntax: (text: string) => pythonSyntax(text),
    component: (name: string): ComponentFile | undefined => antigravityComponent(name),
    componentPaths:[".agents/hooks.json"],
    instructionTarget: antigravity.static.instructionTarget,
    instructionAliases: ['GEMINI.md'],
    skillDirectories: antigravity.static.skillDirectories,
    imports: {
      entries: ['AGENTS.md', 'GEMINI.md'],
      revision: 2,
      resolve: antigravityRuleImports,
    },
  },
  canExecute: !!antigravity.sessions,
  apply(ctx) {
    ctx.provide('agent.antigravity', antigravity);
  },
});

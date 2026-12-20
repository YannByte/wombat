import { defineComponent } from 'cordis';
import type { AgentCapabilities } from '@wombat/agent-support';
import { antigravitySource } from './source.js';
import { antigravityRuleImports, antigravityStaticAdapter } from './static.js';
import {
  antigravityModels, antigravityReadSessions,
  antigravitySessions, antigravityVersion,
} from './session.js';

const antigravity: AgentCapabilities = {
  id: 'antigravity',
  static: antigravityStaticAdapter,
  source: antigravitySource,
  version: antigravityVersion,
  models: antigravityModels,
  readOnly: antigravityReadSessions,
  sessions: antigravitySessions,
};

export const antigravityPlugin = defineComponent({
  name: 'agent.antigravity',
  isCurrent: () => Boolean(process.env.ANTIGRAVITY_AGENT || process.env.ANTIGRAVITY_CONVERSATION_ID),
  revision: 1,
  product: antigravity.id,
  layout: {
    instructionTarget: antigravity.static.instructionTarget,
    instructionAliases: ['GEMINI.md'],
    skillDirectories: antigravity.static.skillDirectories,
    imports: {
      entries: ['AGENTS.md', 'GEMINI.md'],
      revision: 1,
      resolve: antigravityRuleImports,
    },
  },
  canExecute: !!antigravity.sessions,
  apply(ctx) {
    ctx.provide('agent.antigravity', antigravity);
  },
});

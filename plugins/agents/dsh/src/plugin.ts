import { defineComponent } from 'cordis';
import type { AgentCapabilities } from '@wombat/agent-support';
import { dshSource } from './source.js';
import { dshStaticAdapter } from './static.js';
import { dshModels, dshSessions, dshVersion } from './session.js';

const dsh: AgentCapabilities = {
  id: 'dsh',
  static: dshStaticAdapter,
  source: dshSource,
  version: dshVersion,
  models: dshModels,
  sessions: dshSessions,
};

export const dshPlugin = defineComponent({
  name: 'agent.dsh',
  revision: 6,
  product: dsh.id,
  layout: {
    instructionTarget: dsh.static.instructionTarget,
    skillDirectories: dsh.static.skillDirectories,
  },
  canExecute: !!dsh.sessions,
  apply(ctx) {
    ctx.provide('agent.dsh', dsh);
  },
});

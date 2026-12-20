import { dshLogin } from './account.js';
import { defineComponent } from 'cordis';
import { pythonSyntax, type AgentCapabilities } from '@wombat/agent-support';
import { dshSource } from './source.js';
import { dshStaticAdapter } from './static.js';
import { dshModels, dshSessions, dshVersion } from './session.js';

const dsh: AgentCapabilities = {
  id: 'dsh',
  static: dshStaticAdapter,
  source: dshSource,
  version: dshVersion,
  login: dshLogin,
  models: dshModels,
  sessions: dshSessions,
};

export const dshPlugin = defineComponent({
  name: 'agent.dsh',
  revision: 11,
  product: dsh.id,
  layout: {
    pythonSyntax:(text:string)=>pythonSyntax(text),
    product: dsh.id,
    instructionTarget: dsh.static.instructionTarget,
    skillDirectories: dsh.static.skillDirectories,
  },
  canExecute: !!dsh.sessions,
  apply(ctx) {
    ctx.provide('agent.dsh', dsh);
  },
});

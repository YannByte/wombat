import type {ComponentFile} from '@wombat/workspace';
import { dshComponent } from './components.js';
import { dshLogin } from './account.js';
import { defineComponent } from 'cordis';
import {pythonSyntax} from '@wombat/agent-support';
import type {AgentCapabilities} from '@wombat/workspace';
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
  revision: 13,
  product: dsh.id,
  layout: {
    pythonSyntax:(text:string)=>pythonSyntax(text),
    product: dsh.id,
    component:(name:string):ComponentFile|undefined=>dshComponent(name),
    componentPaths:[".dsh/hooks.json","sub_agents/*/AGENT.md"],
    instructionTarget: dsh.static.instructionTarget,
    skillDirectories: dsh.static.skillDirectories,
  },
  canExecute: !!dsh.sessions,
  apply(ctx) {
    ctx.provide('agent.dsh', dsh);
  },
});

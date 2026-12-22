import type {ComponentFile} from '@wombat/workspace';
import {codexComponent} from './components.js';
import {codexBinary,loginMode} from './login.js';
import {connectCodex} from './rpc.js';
import { readSessions } from '@wombat/runtime';
import { CoreError } from '@wombat/runtime/contracts';
import {pythonSyntax} from '@wombat/agent-support';
import type {AgentCapabilities} from '@wombat/workspace';
import { defineComponent } from 'cordis';
import { availableModels, isolatedVersion, prepareIsolation, isolationConfig, adviceProfile, isolationOptions } from './isolated-session.js';
import { codexSource } from './source.js';
import { codexStaticAdapter } from './static.js';
import { codexSessions, requestSessions } from './session.js';
import { codexSkills } from './skill-probe.js';

async function codexVersion(...args: Parameters<typeof isolatedVersion>) {
  try {
    return await isolatedVersion(...args);
  } catch (error) {
    if (error instanceof CoreError && error.code === 'CODEX_UNAVAILABLE') {
      throw new CoreError('AGENT_UNAVAILABLE', 'Codex is unavailable.');
    }
    throw error;
  }
}

const codex: AgentCapabilities = {
  id: 'codex',
  static: codexStaticAdapter,
  version: codexVersion,
  async login(home,cwd,signal) {
    const mode=loginMode(codexBinary());
    if (mode!=='native') return mode;
    prepareIsolation(home,isolationConfig(adviceProfile,'read'));
    try {
      const rpc=await connectCodex({signal},isolationOptions(home,cwd));
      await rpc.close();
      return 'signed_in';
    } catch (error) {
      if (error instanceof CoreError && error.code==='LOGIN_REQUIRED') return 'signed_out';
      throw error;
    }
  },
  models: availableModels,
  readOnly: readSessions(codexSessions),
  source: codexSource,
  sessions: codexSessions,
  skill: codexSkills,
};

export const codexPlugin = defineComponent({
  name: 'agent.codex',
  isCurrent: () => !!process.env.CODEX_THREAD_ID,
  revision: 19,
  product: codex.id,
  layout: {
    pythonSyntax:(text:string)=>pythonSyntax(text),
    product: codex.id,
    component:(name:string):ComponentFile|undefined=>codexComponent(name),
    componentPaths:[".codex/hooks.json",".codex/agents/*.toml","sub_agents/*/AGENT.md"],
    instructionTarget: codex.static.instructionTarget,
    skillDirectories: codex.static.skillDirectories,
  },
  canExecute: !!codex.sessions,
  apply(ctx) {
    const sessions=requestSessions();
    ctx.provide('agent.codex', {...codex,sessions,readOnly:readSessions(sessions)});
  },
});

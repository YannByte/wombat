import { readSessions } from '@wombat/runtime';
import { CoreError } from '@wombat/protocol/shared';
import type { AgentCapabilities } from '@wombat/agent-support';
import { defineComponent } from 'cordis';
import { availableModels, isolatedVersion } from './isolated-session.js';
import { codexSource } from './source.js';
import { codexStaticAdapter } from './static.js';
import { codexSessions } from './session.js';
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
  models: availableModels,
  readOnly: readSessions(codexSessions),
  source: codexSource,
  sessions: codexSessions,
  skill: codexSkills,
};

export const codexPlugin = defineComponent({
  name: 'agent.codex',
  isCurrent: () => !!process.env.CODEX_THREAD_ID,
  revision: 11,
  product: codex.id,
  layout: {
    instructionTarget: codex.static.instructionTarget,
    skillDirectories: codex.static.skillDirectories,
  },
  canExecute: !!codex.sessions,
  apply(ctx) {
    ctx.provide('agent.codex', codex);
  },
});

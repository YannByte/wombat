import { defineComponent } from 'cordis';
import type { AgentCapabilities } from '@wombat/agent-support';
import { claudeSource } from './source.js';
import { claudeStaticAdapter, nativeImports } from './static.js';

const claude: AgentCapabilities = {
  id: 'claude-code',
  static: claudeStaticAdapter,
  source: claudeSource,
};

export const claudeCodePlugin = defineComponent({
  name: 'agent.claude-code',
  isCurrent: () => !!process.env.CLAUDECODE,
  revision: 10,
  product: claude.id,
  layout: {
    product: claude.id,
    instructionTarget: claude.static.instructionTarget,
    skillDirectories: claude.static.skillDirectories,
    imports: {
      entries: ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'],
      revision: 2,
      resolve: nativeImports,
    },
  },
  canExecute: false,
  apply(ctx) {
    ctx.provide('agent.claude-code', claude);
  },
});

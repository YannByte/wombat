import type { StaticAgentProfile } from '@wombat/workspace';
export const codexStatic = {
  skillDirectories: ['.agents/skills'],
  instructionFiles: ['AGENTS.override.md', 'AGENTS.md'],
  supportedVersion: /^0\.172\.\d+(?:[-+].+)?$/,
  configuration: {
    files: ['.codex/config.toml', '.codex/hooks.json'],
    fields: { description: 'string', approval_policy: 'string', sandbox_mode: 'string', project_doc_max_bytes: 'number',
      project_doc_fallback_filenames: 'array', hooks: 'object', features: 'object', mcp_servers: 'object', model: 'string' },
    hookEvents: new Set('SessionStart SessionEnd UserPromptSubmit PreToolUse PostToolUse PermissionRequest PreCompact PostCompact SubagentStart SubagentStop Stop Interrupt'.split(' ')),
    extraHook: 'mcp_tool',
  },
} satisfies StaticAgentProfile;

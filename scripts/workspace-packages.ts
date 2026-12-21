export const pluginCategories = ['agents', 'environments', 'evaluators', 'scorers', 'improvers'] as const;

export const workspacePackages = [
  'protocol',
  'runtime',
  'packages/agent-support',
  'plugins/workspace',
  'plugins/diagnosis',
  'plugins/storage',
  'plugins/evaluation',
  'plugins/improvement',
  'plugins/agents/codex',
  'plugins/agents/claude-code',
  'plugins/agents/dsh',
  'plugins/agents/antigravity',
  'plugins/environments/local',
  'plugins/evaluators/standard',
  'plugins/scorers/standard',
  'plugins/improvers/harness2',
  'plugins/improvers/rules',
  'apps/cli',
] as const;

export const workspacePackageNames: Record<(typeof workspacePackages)[number], string> = {
  protocol: '@wombat/protocol',
  runtime: '@wombat/runtime',
  'packages/agent-support': '@wombat/agent-support',
  'plugins/workspace': '@wombat/workspace',
  'plugins/diagnosis': '@wombat/diagnosis',
  'plugins/storage': '@wombat/storage',
  'plugins/evaluation': '@wombat/evaluation',
  'plugins/improvement': '@wombat/improvement',
  'plugins/agents/codex': '@wombat/agent-codex',
  'plugins/agents/claude-code': '@wombat/agent-claude-code',
  'plugins/agents/dsh': '@wombat/agent-dsh',
  'plugins/agents/antigravity': '@wombat/agent-antigravity',
  'plugins/environments/local': '@wombat/environment-local',
  'plugins/evaluators/standard': '@wombat/evaluator-standard',
  'plugins/scorers/standard': '@wombat/scorer-standard',
  'plugins/improvers/harness2': '@wombat/improver-harness2',
  'plugins/improvers/rules': '@wombat/improver-rules',
  'apps/cli': '@wombat/cli',
};

export const workspaceManifests = workspacePackages.map(name => name + '/package.json');

export const pluginCategories = ['agents', 'environments', 'solvers', 'evaluators', 'scorers', 'improvers'] as const;

export const workspacePackages = [
  'protocol',
  'runtime',
  'packages/agent-support',
  'plugins/workspace',
  'plugins/storage',
  'plugins/evaluation',
  'plugins/improvement',
  'plugins/agents/codex',
  'plugins/agents/claude-code',
  'plugins/agents/dsh',
  'plugins/agents/antigravity',
  'plugins/environments/local',
  'plugins/solvers/native',
  'plugins/evaluators/standard',
  'plugins/scorers/deterministic',
  'plugins/scorers/content',
  'plugins/scorers/blind',
  'plugins/improvers/harness2',
  'plugins/improvers/rules',
  'apps/cli',
] as const;

export const workspacePackageNames: Record<(typeof workspacePackages)[number], string> = {
  protocol: '@wombat/protocol',
  runtime: '@wombat/runtime',
  'packages/agent-support': '@wombat/agent-support',
  'plugins/workspace': '@wombat/workspace',
  'plugins/storage': '@wombat/storage',
  'plugins/evaluation': '@wombat/evaluation',
  'plugins/improvement': '@wombat/improvement',
  'plugins/agents/codex': '@wombat/agent-codex',
  'plugins/agents/claude-code': '@wombat/agent-claude-code',
  'plugins/agents/dsh': '@wombat/agent-dsh',
  'plugins/agents/antigravity': '@wombat/agent-antigravity',
  'plugins/environments/local': '@wombat/environment-local',
  'plugins/solvers/native': '@wombat/solver-native',
  'plugins/evaluators/standard': '@wombat/evaluator-standard',
  'plugins/scorers/deterministic': '@wombat/scorer-deterministic',
  'plugins/scorers/content': '@wombat/scorer-content',
  'plugins/scorers/blind': '@wombat/scorer-blind',
  'plugins/improvers/harness2': '@wombat/improver-harness2',
  'plugins/improvers/rules': '@wombat/improver-rules',
  'apps/cli': '@wombat/cli',
};

export const workspaceManifests = workspacePackages.map(name => name + '/package.json');

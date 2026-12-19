export const pluginCategories = ['agents', 'environments', 'executors', 'evaluators', 'improvers', 'renderers'] as const;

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
  'plugins/environments/local',
  'plugins/executors/isolated',
  'plugins/evaluators/deterministic',
  'plugins/evaluators/content',
  'plugins/evaluators/blind',
  'plugins/improvers/harness2',
  'plugins/improvers/rules',
  'plugins/renderers/html',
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
  'plugins/environments/local': '@wombat/environment-local',
  'plugins/executors/isolated': '@wombat/executor-isolated',
  'plugins/evaluators/deterministic': '@wombat/evaluator-deterministic',
  'plugins/evaluators/content': '@wombat/evaluator-content',
  'plugins/evaluators/blind': '@wombat/evaluator-blind',
  'plugins/improvers/harness2': '@wombat/improver-harness2',
  'plugins/improvers/rules': '@wombat/improver-rules',
  'plugins/renderers/html': '@wombat/renderer-html',
  'apps/cli': '@wombat/cli',
};

export const workspaceManifests = workspacePackages.map(name => name + '/package.json');

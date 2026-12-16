export const workspacePackages = [
  'protocol', 'runtime', 'plugins/workspace', 'plugins/improvers/rules', 'plugins/evaluation',
  'plugins/improvement',
  'plugins/agents',
  'plugins/storage',
  'plugins/executors',
  'plugins/evaluators',
  'plugins/improvers/harness2',
  'plugins/renderers',
  'apps/cli',
] as const;
export const workspaceManifests = workspacePackages.map(name => name + '/package.json');

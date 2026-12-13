export const workspacePackages = [
  'protocol', 'runtime', 'plugins/workspace', 'plugins/inspection', 'plugins/evaluation',
  'plugins/improvement',
  'plugins/agents',
  'plugins/storage',
  'plugins/inspectors',
  'plugins/executors',
  'plugins/evaluators',
  'plugins/strategies',
  'plugins/proposers',
  'plugins/reflectors',
  'plugins/renderers',
  'apps/cli',
] as const;
export const workspaceManifests = workspacePackages.map(name => name + '/package.json');

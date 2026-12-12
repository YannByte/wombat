export const workspacePackages = ['protocol', 'engine', 'cli'] as const;
export const workspaceManifests = workspacePackages.map(name => name + '/package.json');

import { workspaceManifests } from './workspace-packages.ts';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Keep retired hosts out of the CLI build. */
export function deliveryErrors(root: string): string[] {
  const errors: string[] = [];
  for (const removed of ['apps/wombat/package.json','runtime/package.json','protocol/package.json','apps/cli', 'engine/package.json', 'engine/src/index.ts', 'cli/package.json', 'ui', 'web', 'client/package.json', 'packages/wombat/src/web-cli.ts', 'packages/wombat/src/handoff-cli.ts', 'packages/wombat/src/skill-cli.ts', 'plugin', 'apps/codex-plugin',
    'plugins/interfaces/native','packages/wombat/src/composition/native-host.ts','scripts/verify-codex-release.ts','packages/wombat/src/composition/native.ts','scripts/build-codex-plugin.ts']) {
    if (existsSync(path.join(root, removed))) errors.push(`Removed delivery surface: ${removed}`);
  }
  for (const file of ['package.json', ...workspaceManifests]) {
    const value = readFileSync(path.join(root, file), 'utf8');
    if (/@wombat\/(?:ui|web|client|interface-native)|build-web|verify:event-upgrade:browser|"\.\/http"/.test(value)) errors.push(`${file}: removed host dependency or entry`);
  }
  return errors;
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const errors = deliveryErrors(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log('Delivery boundary checks passed.');
}

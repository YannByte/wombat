/** Focused candidate acceptance; the full release gate remains mandatory before publication. */
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {resolveNodeRuntimeLicense} from './native-platforms.ts';
import {toolCommand} from './run-tool.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {values} = parseArgs({args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {'runtime-license': {type: 'string'}}});
const license = resolveNodeRuntimeLicense(values['runtime-license']);
const steps: Array<[string, string, string[]]> = [
  ['Build candidate', 'corepack', ['pnpm', 'build']],
  ['Types and module boundaries', 'corepack', ['pnpm', 'typecheck']],
  ['Repository rules and tool-selection regressions', 'corepack', ['pnpm', 'repo:check']],
  ['Harness runtime entry and removed routes', process.execPath, ['--import', 'tsx', '--test', 'tests/e2e/harness-cli.test.ts']],
  ['Managed installation diagnostics and update regressions', process.execPath, ['--import', 'tsx', '--test',
    'plugins/interfaces/cli/tests/doctor.test.ts', 'plugins/maintenance/tests/update.test.ts']],
  ['Package and installation acceptance', 'corepack', ['pnpm', 'github:pack', '--', '--current-platform', '--reuse-build',
    '--runtime-license', license]],
];
for (const [label, program, args] of steps) {
  console.log(`Release installation verification: ${label}`);
  const result = spawnSync(...toolCommand(program, args), {cwd: root, stdio: 'inherit', timeout: 30 * 60_000});
  if (result.error || result.status !== 0) {
    throw new Error(`${label} failed: ${result.error?.message ?? `exit ${result.status}`}`);
  }
}
console.log(`Installation candidate verified on ${process.platform}/${process.arch}. Full release gates and publication remain separate.`);

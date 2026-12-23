import {execFileSync} from 'node:child_process';
import {cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {installCodex} from '../../plugins/agents/codex/native/delivery.ts';

const source = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2], 'share', 'wombat');
const destination = path.join(root, 'codex');
const marker = '.wombat-codex-marketplace';
const version = JSON.parse(readFileSync(path.join(source, 'release.json'), 'utf8')).version;
function run(command: string, args: string[]): string {
  return execFileSync(command, args, {encoding: 'utf8', timeout: 60_000, maxBuffer: 2 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']});
}
function verify(plugin: string) {
  const response = JSON.parse(run(path.join(plugin, 'bin', 'wombat-native'), ['capabilities']));
  if (response.protocol !== 1 || response.status !== 'completed' || response.data?.version !== version || response.data.host !== 'codex')
    throw Error('Codex plugin identity or runtime check failed');
}

async function install() {
  run('codex', ['plugin', 'marketplace', 'add', '--help']);
  verify(path.join(source, 'plugins', 'wombat'));
  mkdirSync(root, {recursive: true});
  const lock = path.join(root, '.codex-install');
  mkdirSync(lock);
  try {
    const previous = lstatSync(destination, {throwIfNoEntry: false});
    if (previous && (!previous.isDirectory() || !existsSync(path.join(destination, marker))))
      throw Error('Refusing to replace an unmanaged directory ' + destination);
    const stage = mkdtempSync(path.join(lock, 'new-'));
    const backup = path.join(lock, 'previous');
    cpSync(source, stage, {recursive: true});
    writeFileSync(path.join(stage, marker), version + '\n', {flag: 'wx'});
    if (previous) renameSync(destination, backup);
    try {
      renameSync(stage, destination);
      const installed = await installCodex(destination, async args => run('codex', args));
      verify(installed);
      console.log('Installed Wombat Codex plugin ' + version + ' at ' + installed);
    } catch (error) {
      if (existsSync(destination)) renameSync(destination, stage);
      if (previous) renameSync(backup, destination);
      throw error;
    }
    if (previous) rmSync(backup, {recursive: true});
  } finally {
    if (!existsSync(path.join(lock, 'previous'))) rmSync(lock, {recursive: true, force: true});
  }
}
await install().catch(error => {
  console.error(error.message);
  console.error('Check Codex CLI and the wombat-local marketplace source before retrying.');
  process.exitCode = 1;
});

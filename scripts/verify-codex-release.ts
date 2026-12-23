import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {codexArchive, releaseNodeVersion, type GitHubReleaseSet} from './github-release.ts';
import {currentNativeTarget} from './native-platforms.ts';

export function verifyCodexRelease(scratch: string, directory: string, set: GitHubReleaseSet,
  install?: {installer: string; args: string[]; repeat?: boolean}) {
  const target = currentNativeTarget();
  const home = path.join(scratch, 'native home');
  const prefix = path.join(home, '.local');
  const project = path.join(home, 'project');
  const codexHome = path.join(home, '.codex');
  mkdirSync(project, {recursive: true});
  mkdirSync(codexHome);
  const env = {PATH: process.env.PATH, HOME: home, CODEX_HOME: codexHome, WOMBAT_DATA_HOME: path.join(home, 'data'),
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(http|https|all|no)_proxy$/i.test(key)))};
  function run(command: string, args: string[]) {
    return execFileSync(command, args, {cwd: project, env, encoding: 'utf8', timeout: 600_000, maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']});
  }
  const marketplace = install ? path.join(prefix, 'share/wombat/codex') : path.join(home, 'wombat');
  let plugin = path.join(marketplace, 'plugins/wombat');
  if (install) {
    const args = [install.installer, '--codex', ...install.args, '--prefix', prefix];
    run('sh', args);
    if (install.repeat) run('sh', args);
    const listing = JSON.parse(run('codex', ['plugin', 'list', '-m', 'wombat-local', '--json']));
    assert.equal(listing.installed.length, 1);
    assert.equal(listing.installed[0].pluginId, 'wombat@wombat-local');
    assert.equal(listing.installed[0].enabled, true);
    plugin = path.join(codexHome, 'plugins/cache/wombat-local/wombat', set.version);
    assert(!existsSync(path.join(prefix, 'bin')));
  } else {
    run('tar', ['-xzf', path.join(directory, codexArchive(target)), '-C', home]);
  }
  const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(json(path.join(marketplace, 'release.json')), {format: 1, product: 'codex', target,
    source: set.source, version: set.version, sourceSha256: set.sourceSha256, runtime: {name: 'node', version: releaseNodeVersion}});
  assert.deepEqual(json(path.join(plugin, 'runtime.json')).entries, ['wombat']);
  for (const file of ['node-runtime.txt', 'node-dependencies.txt', 'LICENSE', 'inventory.json', 'THIRD_PARTY_NOTICES.md'])
    assert(readFileSync(path.join(plugin, file)).length > 0);
  const native = path.join(plugin, 'bin/wombat-native');
  const capabilities = JSON.parse(run(native, ['capabilities']));
  assert.equal(capabilities.protocol, 1);
  assert.equal(capabilities.data.version, set.version);
  writeFileSync(path.join(project, 'AGENTS.md'), 'Run `pnpm run missing`.\n');
  writeFileSync(path.join(project, 'package.json'), '{"scripts":{}}\n');
  const diagnosis = JSON.parse(run(native, ['diagnosis', 'collect']));
  assert.equal(diagnosis.status, 'completed');
  assert.equal(diagnosis.data.program, set.version);
  assert.equal(diagnosis.data.history.status, 'not_requested');
  assert.equal(diagnosis.data.analysis.sessions, 0);
  assert.equal(diagnosis.data.issues.length, 1);
  console.log(`Codex ${install ? 'installation' : 'archive'} verified on ${target}, including static diagnosis.`);
}

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const installer = readFileSync(new URL('./install/install.sh', import.meta.url), 'utf8');
const windowsInstaller = readFileSync(new URL('./install/install.ps1', import.meta.url), 'utf8');
const functionMatch = installer.match(/(configure_path\(\) \{[\s\S]*?\n\})\nconfigure_path\n/);
const functionSource = functionMatch?.[1];
assert(functionSource, 'install.sh must expose the tested configure_path function');
test('POSIX installer retries every download error over HTTP/1.1', () => {
  assert.match(installer, /curl -fL --http1\.1 --retry 3 --retry-all-errors --retry-delay 2 --connect-timeout 15/);
  assert.equal(installer.match(/^download "\$base\//gm)?.length, 2);
});

test('installers reject the removed browser option without creating an installation', () => {
  assert.doesNotMatch(installer, /--open\)/);
  assert.doesNotMatch(windowsInstaller, /\[switch\]\$Open/);
});

function exercise(home: string, shell: string, modifyPath: boolean, prefix = path.join(home, '.local')): string {
  const script = `${functionSource}\nconfigure_path\nprintf 'ACTIVE_PATH=%s\\n' "$PATH"\n`;
  const file = path.join(home, 'path-test.sh'); writeFileSync(file, script);
  return execFileSync('sh', [file], {encoding: 'utf8', env: {
    HOME: home, SHELL: shell, PATH: '/usr/bin:/bin', bin_dir: path.join(prefix, 'bin'), prefix,
    modify_path: modifyPath ? '1' : '0',
  }});
}

test('POSIX installer adds the default bin directory once to the active shell profile', {skip: process.platform === 'win32'}, t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'wombat-install-path-'));
  t.after(() => rmSync(home, {recursive: true, force: true}));
  const output = exercise(home, '/bin/zsh', true); exercise(home, '/bin/zsh', true);
  assert.ok(output.includes(`ACTIVE_PATH=${path.join(home, '.local', 'bin')}:`));
  const profile = readFileSync(path.join(home, '.zshrc'), 'utf8');
  assert.equal(profile.match(/# Wombat PATH/g)?.length, 1);
  assert.match(profile, /export PATH="\$HOME\/\.local\/bin:\$PATH"/);
});

test('POSIX installer respects path opt-out and does not edit profiles for custom prefixes', {skip: process.platform === 'win32'}, t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'wombat-install-path-'));
  t.after(() => rmSync(home, {recursive: true, force: true}));
  assert.match(exercise(home, '/bin/bash', false), /Add .* to PATH/);
  assert.match(exercise(home, '/bin/bash', true, path.join(home, 'custom')), /Add .* to PATH/);
  assert.throws(() => readFileSync(path.join(home, '.bashrc'), 'utf8'), /ENOENT/);
});

test('removed installation flags fail before creating files', t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-install-options-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  for (const flag of ['--plugin', '--plugin-only', '--service']) {
    const windows = process.platform === 'win32';
    const args = windows
      ? ['-NoProfile','-NonInteractive','-File',path.resolve('scripts/install/install.ps1'),'-Prefix',root,
        {'--plugin':'-Plugin','--plugin-only':'-PluginOnly','--service':'-Service'}[flag]!]
      : [path.resolve('scripts/install/install.sh'), '--prefix', root, flag];
    assert.throws(() => execFileSync(windows ? 'pwsh' : 'sh', args, {timeout:5000,stdio:'pipe'}),
      windows ? /NamedParameterNotFound|parameter cannot be found/i : /Unknown argument/);
    assert.deepEqual(readdirSync(root), []);
  }
});

import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {hashFile} from './artifact-files.ts';
import {codexArchive, releaseArchive} from './github-release.ts';
import {checkCandidate, localOptions, previousLicense} from './install-local.ts';
import {nativeTargets} from './native-platforms.ts';

test('local installation defaults to both entries and keeps paths as single arguments', () => {
  const prefix = path.join(os.tmpdir(), "local ' 安装");
  assert.equal(localOptions(['--prefix', prefix]).target, 'both');
  for (const target of ['cli', 'codex']) {
    assert.deepEqual(localOptions(['--', '--target', target, '--prefix', prefix, '--runtime-license', prefix]),
      {prefix, target, license: prefix});
  }
  assert.throws(() => localOptions(['--target', 'unknown']), /--target/);
  assert.throws(() => localOptions(['--prefix', 'relative']), /absolute/);
  assert.throws(() => localOptions(['--base-url', 'https://example.com']));
});

test('only a matching managed runtime supplies a missing Node notice', t => {
  const prefix = mkdtempSync(path.join(os.tmpdir(), 'wombat-node-'));
  t.after(() => rmSync(prefix, {recursive: true, force: true}));
  const root = path.join(prefix, 'lib/wombat');
  const payload = path.join(root, 'versions', 'local');
  const notice = path.join(payload, 'lib/licenses/node-runtime.txt');
  const executable = path.join(prefix, 'node');
  mkdirSync(path.dirname(notice), {recursive: true});
  mkdirSync(path.join(payload, 'runtime'));
  writeFileSync(notice, 'Node license');
  writeFileSync(path.join(payload, 'runtime/node'), 'same');
  writeFileSync(executable, 'same');
  writeFileSync(path.join(root, 'current.txt'), 'local\n');
  assert.equal(previousLicense(prefix, executable), undefined);
  writeFileSync(path.join(root, '.managed-by-wombat'), 'managed GitHub installation\n');
  assert.equal(previousLicense(prefix, executable), notice);
  writeFileSync(executable, 'different');
  assert.equal(previousLicense(prefix, executable), undefined);
  writeFileSync(path.join(root, 'current.txt'), '../versions/local');
  assert.equal(previousLicense(prefix, path.join(payload, 'runtime/node')), undefined);
});

test('local installation rejects stale sources, mismatched versions and altered archives before switching', t => {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'wombat-pack-'));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  for (const target of nativeTargets) {
    const asset = (archive: string) => {
      const file = path.join(folder, archive);
      writeFileSync(file, 'ok');
      return {archive, bytes: 2, target, sha256: hashFile(file)};
    };
    const set = {format: 1 as const, version: '1.0.0', candidateOnly: true, source: 'rev', sourceSha256: 'hash',
      targets: [target], assets: [asset(releaseArchive(target))], codex: [asset(codexArchive(target))]};
    const check = (candidate: typeof set) => checkCandidate(candidate, target, '1.0.0', 'rev', 'hash', folder);
    check(set);
    for (const change of [{source: 'old'}, {sourceSha256: 'old'}, {candidateOnly: false}, {version: '0.1.0'},
      {assets: []}, {codex: []}, {codex: set.assets}]) assert.throws(() => check({...set, ...change}), /candidate/);
    for (const item of [...set.assets, ...set.codex]) {
      writeFileSync(path.join(folder, item.archive), 'changed');
      assert.throws(() => check(set), /archive mismatch/);
      writeFileSync(path.join(folder, item.archive), 'ok');
    }
  }
});

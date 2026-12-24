import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectNative, nativeTargets, nativeNotices, nodeRuntimeBinary, sha256 } from './native-platforms.ts';
import { releaseNodeVersion } from './github-release.ts';

test('native assembly rejects missing, corrupt, mislabelled and mixed-revision artifacts', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-platform-test-'));
  const target = 'darwin-arm64', version = '0.3.0', source = 'synthetic-commit';
  const folder = path.join(root, target); mkdirSync(folder);
  const runtimeFolder = path.join(folder, 'runtime'); mkdirSync(runtimeFolder);
  const runtime = path.join(runtimeFolder, nodeRuntimeBinary(target)); writeFileSync(runtime, 'synthetic node runtime');
  mkdirSync(path.join(folder,'licenses'));
  for (const file of nativeNotices) writeFileSync(path.join(folder,'licenses',file),'synthetic notice');
  const manifest = { target, version, source, runtime: {name: 'node', version: releaseNodeVersion, sha256: sha256(runtime)}, notices: Object.fromEntries(nativeNotices.map(file => [file,sha256(path.join(folder,'licenses',file))])) };
  const save = value => writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(value));
  try {
    save(manifest); assert.deepEqual(inspectNative(root, target, version, source), manifest);
    for (const mismatch of [{ source: 'other' }, { version: '0.2.0' }, { target: 'darwin-x64' }, { runtime: { ...manifest.runtime, sha256: 'wrong' } }, {runtime: {...manifest.runtime, version: '25.0.0'}}]) {
      save({ ...manifest, ...mismatch }); assert.throws(() => inspectNative(root, target, version, source), /mismatch/);
    }
    save(manifest); writeFileSync(path.join(folder,'licenses','inventory.json'),'corrupted notice');
    assert.throws(() => inspectNative(root, target, version, source), /notice hash mismatch/);
    writeFileSync(path.join(folder,'licenses','inventory.json'),'synthetic notice');
    save(manifest); writeFileSync(runtime, 'corrupted'); assert.throws(() => inspectNative(root, target, version, source), /mismatch/);
    assert.throws(() => inspectNative(root, 'win32-x64', version, source));
    assert.deepEqual(nativeTargets, ['darwin-arm64', 'darwin-x64']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

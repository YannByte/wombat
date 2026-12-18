import assert from 'node:assert/strict';
import {chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {validateDoctorResult} from '@wombat/protocol';
import {collectDoctor, parseDoctorArgs} from '../src/doctor-cli.js';
import packageMetadata from '../package.json' with {type: 'json'};

test('doctor validates a managed installation without scanning sources or using the network', t => {
  const prefix = mkdtempSync(path.join(os.tmpdir(), 'wombat-doctor-'));
  t.after(() => rmSync(prefix, {recursive: true, force: true}));
  const version = packageMetadata.version;
  const id = `${version}-a-b`, payload = path.join(prefix, 'lib', 'wombat', 'versions', id);
  const entry = path.join(payload, 'lib', 'wombat.js'), bin = path.join(prefix, 'bin');
  mkdirSync(path.dirname(entry), {recursive: true}); mkdirSync(bin);
  writeFileSync(entry, ''); writeFileSync(path.join(payload, 'release.json'), JSON.stringify({version}));
  writeFileSync(path.join(prefix, 'lib', 'wombat', 'current.txt'), id);
  const launcher = path.join(bin, process.platform === 'win32' ? 'wombat.cmd' : 'wombat');
  writeFileSync(launcher, '');
  if (process.platform !== 'win32') chmodSync(launcher, 0o755);
  const result = collectDoctor({entryFile: entry, env: {PATH: bin}});
  assert.equal(result.version, version);
  assert.ok(validateDoctorResult(result));
  assert.equal(validateDoctorResult({...result, discovery:{}}), false);
  assert.equal(result.status, 'pass'); assert.equal(result.scannedSources, false); assert.equal(result.networkUsed, false);
  assert.deepEqual(result.checks.map(check => [check.id, check.status]), [['installation','pass'],['path','pass'],['runtime','pass']]);
});

test('doctor reports repairable source and PATH warnings or failures', t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-doctor-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const result = collectDoctor({entryFile: path.join(root, 'dist', 'wombat.js'), env: {PATH: '', CODEX_HOME: path.join(root, 'missing')}});
  assert.equal(result.status, 'warning'); assert.ok(result.checks.every(check => check.message && (check.status === 'pass' || check.repair)));
  assert.equal(parseDoctorArgs(['--json']).json,true);
  assert.throws(() => parseDoctorArgs(['--project','/synthetic']));
  assert.throws(()=>parseDoctorArgs(['--plugin']));
  assert.throws(()=>parseDoctorArgs(['--hooks']));
  assert.throws(()=>parseDoctorArgs(['--root','/synthetic']));
  assert.throws(() => parseDoctorArgs(['--scan']));
});

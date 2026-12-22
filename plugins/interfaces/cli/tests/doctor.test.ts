import assert from 'node:assert/strict';
import test from 'node:test';
import {validateDoctorResult} from '../src/contracts.js';
import {doctorResult,parseDoctorArgs} from '../src/commands/doctor-cli.js';
import packageMetadata from '../package.json' with {type: 'json'};

test('doctor renders structured maintenance facts',()=>{
  const version=packageMetadata.version;
  const result=doctorResult({installation:'managed',path:'pathReady',runtime:process.versions.node,version});
  assert.equal(result.version, version);
  assert.ok(validateDoctorResult(result));
  assert.equal(validateDoctorResult({...result, discovery:{}}), false);
  assert.equal(result.status, 'pass'); assert.equal(result.scannedSources, false); assert.equal(result.networkUsed, false);
  assert.deepEqual(result.checks.map(check => [check.id, check.status]), [['installation','pass'],['path','pass'],['runtime','pass']]);
});

test('doctor reports repairable source and PATH warnings or failures', t => {
  const result=doctorResult({installation:'source',path:'pathMissing',runtime:process.versions.node,version:packageMetadata.version});
  assert.equal(result.status, 'warning'); assert.ok(result.checks.every(check => check.message && (check.status === 'pass' || check.repair)));
  assert.equal(parseDoctorArgs(['--json']).json,true);
  assert.throws(() => parseDoctorArgs(['--project','/synthetic']));
  assert.throws(()=>parseDoctorArgs(['--plugin']));
  assert.throws(()=>parseDoctorArgs(['--hooks']));
  assert.throws(()=>parseDoctorArgs(['--root','/synthetic']));
  assert.throws(() => parseDoctorArgs(['--scan']));
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../../dist/wombat.js', import.meta.url));

test('assembled runtime exposes only Harness operations and preserves legacy data', t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-harness-entry-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data'), project = path.join(root, 'project'), codex = path.join(root, 'codex');
  for (const folder of [data, project, codex]) mkdirSync(folder);
  const legacy = path.join(data, 'live-v2');
  mkdirSync(legacy);
  writeFileSync(path.join(legacy, 'sentinel'), 'existing data');
  writeFileSync(path.join(project, 'AGENTS.md'), 'Original instructions.\n');
  writeFileSync(path.join(project, 'task.txt'), 'Synthetic input.\n');
  const env: NodeJS.ProcessEnv = { ...process.env, WOMBAT_DATA_HOME: data, CODEX_HOME: codex };
  const supported = process.platform === 'darwin' && process.arch === 'arm64';
  if (supported) {
    const host = path.join(root, 'trial-host');
    writeFileSync(host, `#!/bin/sh
[ "$1" = "--version" ] || exit 1
echo "codex-cli 0.160.0"
`, { mode: 0o755 });
    env.WOMBAT_CODEX_BIN = host;
  }
  const cli = (args: string[], status = 0, input?: unknown) => {
    const child = spawnSync(process.execPath, [entry, ...args, '--json'], {
      cwd: project, env, input: input === undefined ? undefined : JSON.stringify(input),
      encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
    });
    assert.ifError(child.error);
    assert.equal(child.status, status, child.stdout + child.stderr);
    return JSON.parse(child.stdout);
  };
  const call = (method: string, params: object, status = 0) =>
    cli(['system', 'call'], status, {method, params});
  assert.deepEqual(cli(['--help']).commands, ['system']);
  const api = cli(['system', 'api', 'harness', '--output-schema']);
  assert.deepEqual(api.methods, ['harness']);
  assert.equal(api.inputSchema.properties.method.const, 'harness');
  assert.ok(api.outputSchema);
  for (const command of ['usage', 'history', 'check', 'clean']) {
    assert.equal(cli([command], 1).error.code, 'INVALID_ARGUMENT');
  }
  for (const method of ['usage','project','artifacts','conversation','config','optimize','timing','setup',
    'account','directories','preferences','prices','collection','monitor']) {
    assert.equal(cli(['system', 'api', method], 1).error.code, 'INVALID_ARGUMENT');
    assert.equal(call(method, {}, 1).error.code, 'INVALID_ARGUMENT');
  }
  assert.equal(cli(['system', 'hook'], 1).error.code, 'INVALID_ARGUMENT');
  assert.equal(call('harness', {action: 'begin', trialId: '01234567-1234-1234-1234-0123456789ab'}, 1).error.code, 'INVALID_ARGUMENT');
  const plan = call('harness', {
    action: 'trial_plan', project, task: 'Write deliverable.md for the supplied task.', files: ['task.txt'],
    checks: [{kind: 'file', id: 'result', path: 'deliverable.md', equals: 'Done.\n'}],
  }, supported ? 0 : 1);
  if (supported) {
    assert.equal(plan.phase, 'planned');
    assert.equal(plan.plan.executions, 4);
    assert.equal(call('harness', {action:'trial_status',trialId:plan.trialId}).phase, 'planned');
    assert.equal(call('harness', {action:'change_review',changeId:plan.trialId}, 1).error.code, 'CHANGE_NOT_FOUND');
  } else assert.equal(plan.error.code, 'TRIAL_PROBE_PLATFORM');
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), 'Original instructions.\n');
  assert.equal(readFileSync(path.join(legacy, 'sentinel'), 'utf8'), 'existing data');
  assert.deepEqual(readdirSync(legacy), ['sentinel']);
});

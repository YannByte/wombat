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
  assert.deepEqual(cli(['--help']).commands, ['agents','models','check','eval','improve','status','pause','cancel','stop','resume','view','apply','undo','system']);
  const config = '[marketplaces.broken]\nsource = "missing"\n';
  writeFileSync(path.join(codex, 'config.toml'), config);
  env.WOMBAT_CODEX_BIN = path.join(root, 'unexpected.cjs');
  writeFileSync(env.WOMBAT_CODEX_BIN, "require('node:fs').writeFileSync(require('node:path').join(process.env.CODEX_HOME, 'unexpected'), 'called')");
  const doctor = cli(['system', 'doctor'], 2);
  assert.equal(doctor.outputVersion, 3);
  assert.deepEqual(doctor.checks.map((check: {id: string}) => check.id), ['installation', 'path', 'runtime']);
  assert.equal(cli(['system', 'doctor', '--project', project], 1).error.code, 'INVALID_ARGUMENT');
  assert.deepEqual(readdirSync(codex), ['config.toml']);
  assert.equal(readFileSync(path.join(codex, 'config.toml'), 'utf8'), config);
  const api = cli(['system', 'api', 'harness', '--output-schema']);
  assert.deepEqual(api.methods, ['harness']);
  assert.equal(api.inputSchema.properties.method.const, 'harness');
  assert.ok(api.outputSchema);
  assert.deepEqual(api.operations.find((o:{name:string})=>o.name==='rules.check').effects,['read']);
  assert.equal(cli(['check','--host','codex'],1).error.code,'INVALID_ARGUMENT');
  assert.equal(call('harness',{action:'check',project,configurationHosts:['codex']},1).error.code,'INVALID_ARGUMENT');
  assert.equal(cli(['improve','Goal','--proposer-model','old'],1).error.code,'INVALID_ARGUMENT');
  const staticCheck = cli(['check']);
  assert.equal(staticCheck.status,'completed');
  assert.equal(staticCheck.data.kind,'check');
  assert.equal(staticCheck.data.project,realpathSync(project));
  assert.equal(call('harness',{action:'agent_step',project,agent:'codex'},1).error.code,'INVALID_ARGUMENT');
  for (const command of ['usage', 'history', 'agent', 'clean']) {
    assert.equal(cli([command], 1).error.code, 'INVALID_ARGUMENT');
  }
  for (const method of ['usage','project','artifacts','conversation','config','optimize','timing','setup',
    'account','directories','preferences','prices','collection','monitor']) {
    assert.equal(cli(['system', 'api', method], 1).error.code, 'INVALID_ARGUMENT');
    assert.equal(call(method, {}, 1).error.code, 'INVALID_ARGUMENT');
  }
  assert.equal(cli(['system', 'hook'], 1).error.code, 'INVALID_ARGUMENT');
  assert.equal(call('harness', {action: 'begin', trialId: '01234567-1234-1234-1234-0123456789ab'}, 1).error.code, 'INVALID_ARGUMENT');
  for (const action of ['trial_plan', 'trial_run', 'trial_status', 'trial_verify']) {
    assert.equal(call('harness', { action, trialId: '01234567-1234-1234-1234-0123456789ab' }, 1).error.code, 'INVALID_ARGUMENT');
  }
  const check = call('harness', { action: 'check', project });
  assert.equal(check.kind, 'check');
  assert.ok(check.capabilities.every((item: { loadObservation: boolean; isolatedExecution: boolean }) =>
    !item.loadObservation && !item.isolatedExecution));
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), 'Original instructions.\n');
  assert.equal(readFileSync(path.join(legacy, 'sentinel'), 'utf8'), 'existing data');
  assert.deepEqual(readdirSync(legacy), ['sentinel']);
});

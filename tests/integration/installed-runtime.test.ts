import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createHarnessTrial } from '../../client/src/node/harness-state.js';

test('installed runtime discovers the Harness contract and runs outside the repository with only the CLI bundle', { timeout: 45000 }, t => {
  const temp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'wombat-skill-flow-')));

  try {
    const installed = path.join(temp, 'runtime');
    mkdirSync(installed);
    const dist = path.resolve('dist');
    for (const name of readdirSync(dist).filter(name => /^wombat(?:-.*)?\.js$/.test(name))) cpSync(path.join(dist, name), path.join(installed, name));
    cpSync(path.join(dist, 'skill'), path.join(installed, 'skill'), {recursive:true});
    const env = { ...process.env, WOMBAT_DATA_HOME: path.join(temp, 'data'), CODEX_HOME: path.join(temp, 'codex') };
    const previousData = process.env.WOMBAT_DATA_HOME;
    process.env.WOMBAT_DATA_HOME = env.WOMBAT_DATA_HOME;
    t.after(() => {
      if (previousData === undefined) delete process.env.WOMBAT_DATA_HOME;
      else process.env.WOMBAT_DATA_HOME = previousData;
    });
    const project = path.join(temp, 'project');
    mkdirSync(project);
    writeFileSync(path.join(project, 'AGENTS.md'), 'Write the requested result.');
    writeFileSync(path.join(project, 'input.txt'), 'Expected input.');
    const trial = createHarnessTrial({
      action: 'trial_plan', project, task: 'Write a result.', files: ['input.txt'],
      checks: [{kind: 'file', id: 'result', path: 'result.txt', equals: 'done'}],
      globalInstructionSources: [], hostVersion: '0.172.0',
    });
    const run = (args: string[], status = 0, input?: string) => {
      const result = spawnSync(process.execPath, [path.join(installed,'wombat.js'), ...args, '--json'], {
        env, cwd: temp, encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024, input,
      });
      assert.ifError(result.error);
      assert.equal(result.status, status, result.stdout + result.stderr);
      return JSON.parse(result.stdout);
    };
    assert.deepEqual(run(['system','api']).methods, ['harness']);
    assert.equal(run(['system','call'],0,JSON.stringify({method:'harness', params:{action:'trial_status', trialId:trial.trialId}})).phase, 'planned');
    assert.equal(run(['system','call'],1,JSON.stringify({method:'harness', params:{action:'trial_status', trialId:'invalid'}})).error.code, 'INVALID_ARGUMENT');
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

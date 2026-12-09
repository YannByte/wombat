import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('installed runtime discovers the Harness contract and reaches the bundled core outside the repository', { timeout: 45000 }, async () => {
  const temp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'wombat-skill-flow-')));

  try {
    const installed = path.join(temp, 'runtime');
    mkdirSync(installed);
    const dist = path.resolve('dist');
    for (const name of readdirSync(dist).filter(name => /^wombat(?:-.*)?\.js$/.test(name))) cpSync(path.join(dist, name), path.join(installed, name));
    const coreName = process.platform === 'win32' ? 'wombat-core.exe' : 'wombat-core';
    cpSync(path.join(dist, coreName), path.join(installed, coreName));
    cpSync(path.join(dist, 'skill'), path.join(installed, 'skill'), {recursive:true});
    accessSync(path.join(installed, coreName), constants.X_OK);
    const env = { ...process.env, WOMBAT_DATA_HOME: path.join(temp, 'data'), CODEX_HOME: path.join(temp, 'codex'), WOMBAT_CORE_BIN: '' };
    const run = (args: string[], status = 0, input?: string) => {
      const result = spawnSync(process.execPath, [path.join(installed,'wombat.js'), ...args, '--json'], {
        env, cwd: temp, encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024, input,
      });
      assert.ifError(result.error);
      assert.equal(result.status, status, result.stdout + result.stderr);
      return JSON.parse(result.stdout);
    };
    assert.deepEqual(run(['system','api']).methods, ['harness']);
    assert.equal(run(['system','call'],1,JSON.stringify({method:'harness', params:{action:'status', trialId:'invalid'}})).error.code, 'INVALID_ARGUMENT');
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

import {confirmed} from '../approval-fixture.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('installed runtime discovers the Harness contract and runs outside the repository with only the CLI bundle', { timeout: 45000 }, () => {
  const temp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'wombat-skill-flow-')));

  try {
    const installed = path.join(temp, 'runtime');
    mkdirSync(installed);
    const dist = path.resolve('dist');
    for (const name of readdirSync(dist).filter(name => /^wombat(?:-.*)?\.js$/.test(name))) cpSync(path.join(dist, name), path.join(installed, name));
    cpSync(path.join(dist, 'skill'), path.join(installed, 'skill'), {recursive:true});
    const env = { ...process.env, WOMBAT_DATA_HOME: path.join(temp, 'data'), CODEX_HOME: path.join(temp, 'codex') };
    const project = path.join(temp, 'project');
    mkdirSync(project);
    const instructions = path.join(project, 'AGENTS.md');
    const before = '# Release\n\nRun `pnpm run verify:installation`.\n';
    writeFileSync(instructions, before);
    writeFileSync(path.join(project, 'package.json'), JSON.stringify({ scripts: { 'verify:install': 'echo verified' } }));
    const run = (args: string[], status = 0, input?: string) => {
      const result = confirmed(env.WOMBAT_DATA_HOME,()=>spawnSync(process.execPath, [path.join(installed,'wombat.js'), ...args, '--json'], {
        env, cwd: temp, encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024, input,
      }));
      assert.ifError(result.error);
      assert.equal(result.status, status, result.stdout + result.stderr);
      return JSON.parse(result.stdout);
    };
    assert.deepEqual(run(['system','api']).methods, ['harness']);
    const call = (params: object, exit = 0) => run(['system','call'], exit, JSON.stringify({ method: 'harness', params }));
    const check = call({ action: 'check', project, rules: ['workflow.entry'] });
    const finding = check.findings[0];
    assert.equal(finding.repairable,true);
    const repair=call({action:'improvement_repair',project,checkId:check.checkId,findingId:finding.id});
    assert.equal(repair.reason,'RECHECK_PASSED');
    const review = call({action:'change_review',...repair.candidates[0]});
    const applied = call({ action: 'change_apply', changeId: review.changeId, revision: review.revision, activationVersion: review.activationVersion });
    assert.equal(applied.status, 'applied');
    assert.equal(call({ action: 'recheck', project, checkId: check.checkId, findingId: finding.id }).findings[0].status, 'passed');
    assert.equal(call({ action: 'change_undo', receiptId: applied.receiptId }).status, 'undone');
    assert.equal(readFileSync(instructions, 'utf8'), before);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

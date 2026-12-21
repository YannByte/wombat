import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('installed runtime discovers native commands and runs outside the repository with only the CLI bundle', { timeout: 45000 }, () => {
  const temp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'wombat-cli-flow-')));

  try {
    const installed = path.join(temp, 'runtime');
    mkdirSync(installed);
    const dist = path.resolve('dist');
    for (const name of readdirSync(dist).filter(name => /^wombat(?:-.*)?\.js$/.test(name))) cpSync(path.join(dist, name), path.join(installed, name));
    const env = { ...process.env, WOMBAT_DATA_HOME: path.join(temp, 'data'), CODEX_HOME: path.join(temp, 'codex') };
    const project = path.join(temp, 'project');
    mkdirSync(project);
    const instructions = path.join(project, 'AGENTS.md');
    const before = '# Release\n\nRun `pnpm run verify:installation`.\n';
    writeFileSync(instructions, before);
    writeFileSync(path.join(project, 'package.json'), JSON.stringify({ scripts: { 'verify:install': 'echo verified' } }));
    const run = (args: string[], status = 0) => {
      const result = spawnSync(process.execPath, [path.join(installed,'wombat.js'), ...args, '--json'], {
        env, cwd: temp, encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
      });
      assert.ifError(result.error);
      assert.equal(result.status, status, result.stdout + result.stderr);
      return JSON.parse(result.stdout);
    };
    assert.deepEqual(run(['system','--help']).commands,['review','doctor','update']);
    const check = run(['diagnose','--project',project,'--rule','workflow.entry']).data.check;
    const finding = check.findings[0];
    assert.equal(finding.repairable,true);
    const repair=run(['improve','start','--project',project,'--check-id',check.checkId,'--finding-id',finding.id]);
    assert.equal(repair.reason,'RECHECK_PASSED');
    const pin=['--change-id',repair.candidates[0].changeId,'--revision',repair.candidates[0].revision];
    run(['change','review',...pin],1);
    const review = run(['change','review','--project',project,...pin]);
    const applied = run(['change','apply','--project',project,...pin,'--activation-version',String(review.activationVersion)]);
    assert.equal(applied.status, 'applied');
    assert.equal(run(['diagnose','recheck','--project',project,'--check-id',check.checkId,'--finding-id',finding.id]).data.findings[0].status, 'passed');
    assert.equal(run(['change','undo','--project',project,'--receipt-id',applied.receiptId]).status, 'undone');
    assert.equal(readFileSync(instructions, 'utf8'), before);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

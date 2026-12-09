import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createHarnessTrial, updateHarnessTrial } from '../src/node/harness-state.js';
import { requestHarness } from '../src/node/index.js';

test('a completed trial publishes a revision into the common change path', async t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-state-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const previous = process.env.WOMBAT_DATA_HOME;
  process.env.WOMBAT_DATA_HOME = path.join(root, 'data');
  t.after(() => {
    if (previous === undefined) delete process.env.WOMBAT_DATA_HOME;
    else process.env.WOMBAT_DATA_HOME = previous;
  });
  const project = path.join(root, 'project');
  const target = path.join(project, 'AGENTS.md');
  const original = 'Original instructions.\n';
  const candidate = 'Check the installation before finishing.\n';
  mkdirSync(project);
  writeFileSync(target, original);
  writeFileSync(path.join(project, 'task.txt'), 'Task material.\n');
  const planned = createHarnessTrial({
    action: 'trial_plan', project, task: 'Verify installation', files: ['task.txt'],
    hostVersion: '0.172.0', checks: [{ kind: 'file', id: 'check', path: 'result.txt', equals: 'ok' }],
    globalInstructionSources: [],
  });
  const { trialId } = planned;
  const report = path.join(planned.directory, 'report.json');
  assert.equal(updateHarnessTrial({ action: 'begin', trialId }).phase, 'running');
  writeFileSync(report, '{}');
  updateHarnessTrial({ action: 'finish', trialId, outcome: {
    model: 'fixture', candidate, report, rationale: 'The verification check passed.',
    stages: ['baseline', 'general', 'domain', 'composed'].map(stage => ({
      stage, checks: [{ id: 'check', passed: stage === 'composed' }],
    })),
  } });
  const complete = await requestHarness({ action: 'trial_status', trialId }, {});
  assert.equal(complete.kind, 'trial');
  assert.equal(complete.recommendation, 'review_composed');
  const change = await requestHarness({ action: 'change_review', changeId: complete.changeId! }, {});
  assert.equal(change.kind, 'change');
  assert.equal(change.origin, 'trial');
  const applied = await requestHarness({ action: 'change_apply', changeId: change.changeId, revision: change.revision }, {});
  assert.equal(applied.kind, 'change');
  assert.equal(applied.status, 'applied');
  assert.equal(readFileSync(target, 'utf8'), candidate);
  const undone = await requestHarness({ action: 'change_undo', receiptId: applied.receiptId! }, {});
  assert.equal(undone.kind, 'change');
  assert.equal(undone.status, 'undone');
  assert.equal(readFileSync(target, 'utf8'), original);
});

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { collectFiles } from '../src/infra/workspace-inventory.js';
import { commandSubject } from '../src/domains/check/commands.js';
import { evaluate } from '../src/domains/check/rules.js';

test('rules reuse one observed package inventory and evaluate deterministic facts', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-facts-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const packageFile = path.join(project, 'package.json');
  const source = path.join(project, 'reference.md');
  writeFileSync(source, 'npm run verify');
  writeFileSync(packageFile, '{"scripts":{"verify":"test"}}');
  const scope = { project, cwd: project, host: 'codex' as const };
  const ref = { locator: 'setup/1', command: readFileSync(source, 'utf8'), offset: 0, knownCwd: true };
  const files = collectFiles(project);
  const observed = files.file(source);
  const workflow = commandSubject(files, scope, observed, ref, { rule: 'workflow.entry', generated: new Set() });
  assert.equal(evaluate(scope, workflow).status, 'pass');
  assert.deepEqual(evaluate(scope, workflow), evaluate(scope, workflow));
  writeFileSync(packageFile, '{"scripts":{}}');
  const hook = commandSubject(files, scope, observed, ref, { rule: 'hook.target', generated: new Set() });
  assert.equal(evaluate(scope, hook).status, 'pass');
  assert.equal(hook.evidence[1]?.fingerprint, workflow.evidence[1]?.fingerprint);

  const fresh = commandSubject(collectFiles(project), scope, observed, ref, { rule: 'workflow.entry', generated: new Set() });
  assert.equal(evaluate(scope, fresh).status, 'issue');
  rmSync(packageFile);
  const unknown = commandSubject(collectFiles(project), scope, observed, ref, { rule: 'workflow.entry', generated: new Set() });
  assert.equal(evaluate(scope, unknown).status, 'unconfirmed');
});

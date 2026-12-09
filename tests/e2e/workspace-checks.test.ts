import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import type { CheckResult, ChangeResult } from '../../client/src/generated/harness-response.js';
import type { Request } from '../../client/src/generated/agent-request.js';
import { validate } from '../../client/src/generated/validate-harness-response.js';

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-checks-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'workspace');
  const data = path.join(root, 'data');
  mkdirSync(project);
  const write = (file: string, content: string | object) => {
    const full = path.join(project, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
  };
  const call = (params: Request['params'], exit = 0) => {
    const child = spawnSync(process.execPath, [path.resolve('dist/wombat.js'), 'system', 'call', '--json'], {
      cwd: project, env: { ...process.env, WOMBAT_DATA_HOME: data }, input: JSON.stringify({ method: 'harness', params }),
      timeout: 12_000, encoding: 'utf8',
    });
    assert.ifError(child.error);
    assert.equal(child.status, exit, child.stderr + child.stdout);
    const response: unknown = JSON.parse(child.stdout);
    if (!exit) assert.ok(validate(response), JSON.stringify(validate.errors));
    return response;
  };
  return { root, project, data, write, call };
}

test('workspace check reviews, applies and rechecks the same release instruction, then undoes it', t => {
  const { project, data, write, call } = setup(t);
  const rules = ['workflow.entry'];
  const before = '# Release\n\n1. Run `pnpm run verify:installation`.\n\n## Example\n\n```sh\npnpm run imaginary\n```\n';
  write('AGENTS.md', before);
  write('package.json', { scripts: { 'verify:install': 'touch unexpected', prepare: 'touch unexpected' } });
  const check = call({ action: 'check', project, rules }) as CheckResult;
  assert.equal(check.findings.length, 1);
  const [broken] = check.findings;
  assert.equal(broken?.status, 'issue');
  assert.ok(broken.changeId);
  const change = call({ action: 'change_review', changeId: broken.changeId }) as ChangeResult;
  assert.match(change.diff, /\+1\. Run `pnpm run verify:install`/);
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), before);
  assert.equal(existsSync(path.join(project, 'unexpected')), false);

  write('package.json', { scripts: { 'verify:install': 'touch unexpected', prepare: 'echo changed' } });
  assert.deepEqual((call({ action: 'change_apply', changeId: change.changeId, revision: change.revision }, 1) as {error:{code:string}}).error.code, 'CHANGE_CONFLICT');
  write('package.json', { scripts: { 'verify:install': 'touch unexpected', prepare: 'touch unexpected' } });
  const key = createHash('sha256').update(project).digest('hex');
  const lease = new DatabaseSync(path.join(data, 'workspace-locks-v1', key + '.sqlite'));
  try {
    lease.exec('BEGIN IMMEDIATE');
    const busy = call({ action: 'change_apply', changeId: change.changeId, revision: change.revision }, 1) as {error:{code:string}};
    assert.equal(busy.error.code, 'WORKSPACE_BUSY');
  } finally { lease.close(); }
  const applied = call({ action: 'change_apply', changeId: change.changeId, revision: change.revision }) as ChangeResult;
  assert.ok(applied.receiptId);
  assert.equal(applied.status, 'applied');
  const again = call({ action: 'change_apply', changeId: change.changeId, revision: change.revision }) as ChangeResult;
  assert.equal(again.receiptId, applied.receiptId);

  const after = before.replace('verify:installation', 'verify:install');
  write('AGENTS.md', after.replace('1. Run', 'A release note.\n\n1. Run'));
  const rechecked = call({ action: 'recheck', checkId: check.checkId, findingId: broken.id }) as CheckResult;
  assert.equal(rechecked.findings[0]?.id, broken.id);
  assert.equal(rechecked.findings[0]?.status, 'pass');
  assert.equal(rechecked.findings[0]?.correspondence, 'matched');
  assert.deepEqual((call({ action: 'change_undo', receiptId: applied.receiptId }, 1) as {error:{code:string}}).error.code, 'CHANGE_CONFLICT');

  write('AGENTS.md', after);
  const journal = path.join(data, 'changes-v1', change.changeId + '.json');
  const pending = JSON.parse(readFileSync(journal, 'utf8'));
  writeFileSync(journal, JSON.stringify({ ...pending, phase: 'applying' }));
  assert.equal((call({ action: 'change_review', changeId: change.changeId }) as ChangeResult).status, 'applied');
  assert.equal((call({ action: 'change_undo', receiptId: applied.receiptId }) as ChangeResult).status, 'undone');
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), before);
});

test('both host scopes report independent facts, and explicit observations stay separate from declarations', t => {
  const { project, write, call } = setup(t);
  write('AGENTS.md', '# Release\n\n1. Run `npm run verify:install`.\n');
  write('AGENTS.override.md', readFileSync(path.join(project, 'AGENTS.md'), 'utf8'));
  write('CLAUDE.md', '# Release\n\n@./rules/release.md\n\n@./missing.md\n');
  write('rules/release.md', '# Release\n\n@../CLAUDE.md\n');
  write('.claude/skills/release/SKILL.md', '---\nname: release\ndescription: Release the project.\n---\n\n1. Read [the checklist](checklist.md).\n');
  write('.claude/settings.json', {
    permissions: { allow: ['Bash'] },
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: './missing.sh' }, { type: 'command', command: './$BOOTSTRAP.sh' }] }] },
  });
  write('.codex/config.toml', 'project_doc_max_bytes = 32768\n');
  const scope = { project, configurationHosts: ['codex', 'claude-code'] as ('codex'|'claude-code')[],
    hostVersions: { codex: '0.172.0', 'claude-code': '2.1.0' } };
  const task = { hook: 'SessionStart/1/1', requiredOperation: 'Bash' };
  const requested = ['instruction.entry', 'instruction.import', 'skill.manifest', 'skill.reference', 'hook.definition', 'hook.target', 'hook.activation', 'permission.task'];
  const check = call({ action: 'check', ...scope, requiredInstructions: ['AGENTS.md', 'CLAUDE.md'], task, rules: requested }) as CheckResult;
  assert.ok(check.findings.some(f => f.rule === 'instruction.entry' && f.host === 'codex' && f.subject.endsWith('#AGENTS.md') && f.status === 'pass'));
  assert.ok(check.findings.some(f => f.rule === 'instruction.import' && f.message.includes('cycle') && f.status === 'issue'));
  assert.ok(check.findings.some(f => f.rule === 'instruction.import' && f.message.includes('absent') && f.status === 'issue'));
  assert.ok(check.findings.some(f => f.rule === 'skill.manifest' && f.status === 'pass'));
  assert.ok(check.findings.some(f => f.rule === 'skill.reference' && f.status === 'issue'));
  assert.ok(check.findings.some(f => f.rule === 'hook.definition' && f.status === 'pass'));
  const hook = check.findings.find(f => f.rule === 'hook.target' && f.host === 'claude-code' && f.subject.endsWith('SessionStart/1/1'))!;
  assert.equal(hook.status, 'issue');
  assert.ok(check.findings.some(f => f.rule === 'hook.target' && f.status === 'unconfirmed'));
  assert.ok(check.findings.some(f => f.rule === 'hook.activation' && f.status === 'unconfirmed'));
  assert.ok(check.findings.some(f => f.rule === 'permission.task' && f.status === 'unconfirmed'));

  write('host.json', { project, cwd: project, hosts: {
    'claude-code': { version: '2.1.0', hooks: { [task.hook]: 'unregistered' },
      permissions: { Bash: { decision: 'deny', source: 'managed-settings.json' } } },
  } });
  const observed = call({ action: 'check', ...scope, task, evidenceFile: 'host.json' }) as CheckResult;
  const permission = observed.findings.find(f => f.rule === 'permission.task' && f.host === 'claude-code');
  assert.equal(permission?.status, 'issue');
  assert.deepEqual(permission?.evidence.map(e => e.basis), ['static', 'host_observation']);
  assert.ok(observed.findings.some(f => f.rule === 'hook.activation' && f.host === 'claude-code' && f.status === 'issue'));

  write('fixed.sh', 'touch unexpected\n');
  const settings = path.join(project, '.claude/settings.json');
  const updated = readFileSync(settings, 'utf8').replace('./missing.sh', './fixed.sh');
  write('.claude/settings.json', '\n' + updated);
  const rechecked = call({ action: 'recheck', checkId: check.checkId, findingId: hook.id }) as CheckResult;
  assert.equal(rechecked.findings[0]?.correspondence, 'matched');
  assert.equal(rechecked.findings[0]?.status, 'pass');
  assert.equal(existsSync(path.join(project, 'unexpected')), false);
});

test('read-only checks preserve unknown and inapplicable states and report scope or rule drift', t => {
  const { project, data, write, call } = setup(t);
  write('sub/AGENTS.md', '# Release\n\n1. Run `pnpm run verify`.\n');
  const empty = call({ action: 'check', project, rules: ['workflow.entry'] }) as CheckResult;
  assert.equal(empty.findings[0]?.status, 'not_applicable');
  const sub = call({ action: 'check', project, cwd: 'sub', rules: ['workflow.entry'] }) as CheckResult;
  assert.equal(sub.findings[0]?.status, 'unconfirmed');
  const state = path.join(data, 'checks-v1', sub.checkId + '.json');
  const stored = JSON.parse(readFileSync(state, 'utf8'));
  stored.result.findings[0].revision = '0';
  writeFileSync(state, JSON.stringify(stored));
  const revision = call({ action: 'recheck', checkId: sub.checkId }) as CheckResult;
  assert.equal(revision.findings[0]?.correspondence, 'revision_changed');
  renameSync(path.join(project, 'sub'), path.join(project, 'elsewhere'));
  const scope = call({ action: 'recheck', checkId: sub.checkId }) as CheckResult;
  assert.equal(scope.findings[0]?.correspondence, 'scope_changed');

  write('.claude/settings.json', '{"hooks": }');
  const invalid = call({ action: 'check', project, configurationHosts: ['claude-code'] }) as CheckResult;
  assert.equal(invalid.findings.find(f => f.rule === 'config.structure')?.status, 'issue');
  assert.equal(invalid.findings.find(f => f.rule === 'hook.target')?.causedBy,
    invalid.findings.find(f => f.rule === 'config.structure')?.id);
});

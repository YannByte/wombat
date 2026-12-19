import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectFiles, type Scope } from '@wombat/workspace';
import { claudeStaticAdapter } from '../src/static.js';

function makeFiles(project: string) {
  return collectFiles({
    stat: lstatSync as Parameters<typeof collectFiles>[0]['stat'],
    canonical: target => realpathSync(target),
    entries: target => readdirSync(target, { withFileTypes: true }),
    readRegular: target => ({ text: readFileSync(target, 'utf8'), mode: 0o600 }),
  }, project);
}

test('Claude Code combines multiple instruction files, resolves imports and tracks local settings precedence', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-claude-static-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const write = (rel: string, text: string) => {
    const full = path.join(project, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  write('CLAUDE.md', 'Root rules\n@./rules/extra.md\n');
  write('.claude/CLAUDE.md', 'Claude dir rules');
  write('CLAUDE.local.md', 'Local rules');
  write('rules/extra.md', 'Extra rules');
  write('.claude/settings.json', JSON.stringify({ permissions: { allow: ['Bash(git status)'] } }));
  write('.claude/settings.local.json', JSON.stringify({ permissions: { deny: ['Bash(rm -rf)'] } }));

  const scope: Scope = { project, cwd: project, agent: 'claude-code' };
  const files = makeFiles(project);
  const config = claudeStaticAdapter.configuration(files, scope);
  assert.equal(config.records.length, 2);
  const localFact = config.facts.find(f => f.evidence[0]?.source.endsWith('settings.local.json'));
  assert.match(localFact?.detail ?? '', /Local settings take precedence/);

  const discovery = claudeStaticAdapter.instructions(files, scope, config);
  assert.deepEqual(
    discovery.instructions.map(f => path.relative(project, f.source).split(path.sep).join('/')),
    ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'],
  );
  assert.equal(discovery.shadowedBy?.size, 0);

  const imported = claudeStaticAdapter.imports!(files, project, discovery.instructions);
  assert.ok(imported.sources.some(s => s.source === path.join(project, 'rules/extra.md')));

  // Without runtime observation, hook and permission decisions stay unconfirmed.
  const observations = claudeStaticAdapter.observe(files, scope, config.hooks, config.records, {
    hook: 'PreToolUse',
    operations: ['Bash(git status)'],
  });
  assert.equal(observations.find(o => o.kind === 'hook')?.status, undefined);
  assert.equal(observations.find(o => o.kind === 'policy')?.decision, undefined);
});

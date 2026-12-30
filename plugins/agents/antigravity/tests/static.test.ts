import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectFiles, type Scope } from '@wombat/workspace';
import {
  antigravityStaticAdapter,
} from '../src/static.js';

function makeFiles(project: string) {
  return collectFiles({
    stat: lstatSync as Parameters<typeof collectFiles>[0]['stat'],
    canonical: target => realpathSync(target),
    entries: target => readdirSync(target, { withFileTypes: true }),
    readRegular: target => ({ text: readFileSync(target, 'utf8'), mode: 0o600 }),
  }, project);
}

function makeWorkspace(t: test.TestContext) {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-static-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const write = (rel: string, text: string) => {
    const full = path.join(project, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
    return full;
  };
  return { project, write };
}

test('Antigravity validates Skills, skills.json filters, precedence and prevents invalid candidates from shadowing valid ones', t => {
  const { project, write } = makeWorkspace(t);
  mkdirSync(path.join(project, '.git'), { recursive: true });

  // Invalid candidate in higher-priority directory must NOT shadow valid skill in skills.json.
  write('.agents/skills/deploy/SKILL.md', '---\nname: deploy\n---\nMissing description.\n');
  write('shared/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Valid shared deploy skill.\n---\nSteps.\n');
  write('shared/skills/skip-me/SKILL.md', '---\nname: skip-me\ndescription: Excluded skill.\n---\nSteps.\n');
  write('.agents/skills/lint/SKILL.md', '---\nname: lint\ndescription: Workspace lint skill.\n---\nSteps.\n');
  write('shared/skills/lint/SKILL.md', '---\nname: lint\ndescription: Shared lint skill.\n---\nSteps.\n');
  write('.agents/skills.json', JSON.stringify({
    entries: [
      { path: 'shared/skills', exclude: ['skip-me'] },
      { path: '~/outside-skills' },
    ],
  }));

  const scope: Scope = { project, cwd: project, agent: 'antigravity' };
  const files = makeFiles(project);
  const result = antigravityStaticAdapter.skills(files, scope);

  // Invalid deploy candidate reported invalid, never registered as winner over shared/skills/deploy.
  const invalidDeploy = result.facts.find(f => f.evidence[0]?.source.endsWith('.agents/skills/deploy/SKILL.md'));
  assert.equal(invalidDeploy?.state, 'invalid');
  assert.ok(!result.overrides?.some(([winner]) => winner.endsWith('.agents/skills/deploy/SKILL.md')));

  // Workspace lint shadows declared shared lint.
  assert.ok(result.overrides?.some(([winner, shadowed]) =>
    winner.endsWith('.agents/skills/lint/SKILL.md') && shadowed.endsWith('shared/skills/lint/SKILL.md')));

  // Excluded skill was skipped.
  assert.ok(!result.sources.some(s => s.source.endsWith('skip-me/SKILL.md')));

  // External ~/.gemini/config/ and ~/outside-skills are reported as gaps.
  assert.ok(result.gaps?.some(g => g.includes('~/.gemini/config/')));
  assert.ok(result.gaps?.some(g => g.includes('~/outside-skills')));
});

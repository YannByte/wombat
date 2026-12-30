import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectFiles, type Scope } from '@wombat/workspace';
import { codexStaticAdapter } from '../src/static.js';

function makeFiles(project: string) {
  return collectFiles({
    stat: lstatSync as Parameters<typeof collectFiles>[0]['stat'],
    canonical: target => realpathSync(target),
    entries: target => readdirSync(target, { withFileTypes: true }),
    readRegular: target => ({ text: readFileSync(target, 'utf8'), mode: 0o600 }),
  }, project);
}

test('Codex Skill names must match the folder', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-codex-static-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const write = (rel: string, text: string) => {
    const full = path.join(project, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  write('.agents/skills/valid-skill/SKILL.md', '---\nname: valid-skill\ndescription: Valid Codex Skill.\n---\nSteps.');
  write('.agents/skills/mismatch/SKILL.md', '---\nname: other-name\ndescription: Mismatched folder.\n---\nSteps.');

  const scope: Scope = { project, cwd: project, agent: 'codex' };
  const skills = codexStaticAdapter.skills(makeFiles(project), scope);
  const validFact = skills.facts.find(f => f.identity.includes('valid-skill'));
  const mismatchFact = skills.facts.find(f => f.identity.includes('mismatch'));
  assert.equal(validFact?.state, 'present');
  assert.equal(mismatchFact?.state, 'invalid');
});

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

test('Codex static adapter handles instruction overrides, fallbacks, byte budgets and folder-matched Skills', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-codex-static-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const write = (rel: string, text: string) => {
    const full = path.join(project, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  write('.codex/config.toml', 'project_doc_fallback_filenames = ["TEAM.md"]\nproject_doc_max_bytes = 64\n');
  write('AGENTS.override.md', 'Override instructions.');
  write('AGENTS.md', 'Base instructions.');
  write('TEAM.md', 'Fallback instructions.');
  write('.agents/skills/valid-skill/SKILL.md', '---\nname: valid-skill\ndescription: Valid Codex Skill.\n---\nSteps.');
  write('.agents/skills/mismatch/SKILL.md', '---\nname: other-name\ndescription: Mismatched folder.\n---\nSteps.');

  const scope: Scope = { project, cwd: project, agent: 'codex' };
  const files = makeFiles(project);
  const config = codexStaticAdapter.configuration(files, scope);
  const discovery = codexStaticAdapter.instructions(files, scope, config);
  assert.deepEqual(discovery.instructions.map(f => path.basename(f.source)), ['AGENTS.override.md']);
  assert.equal(discovery.shadowedBy?.get(path.join(project, 'AGENTS.md')), path.join(project, 'AGENTS.override.md'));
  assert.equal(discovery.shadowedBy?.get(path.join(project, 'TEAM.md')), path.join(project, 'AGENTS.override.md'));

  // Exceeding project_doc_max_bytes marks the selected entry truncated.
  write('AGENTS.override.md', 'x'.repeat(100));
  const oversized = codexStaticAdapter.instructions(makeFiles(project), scope, config);
  assert.equal(oversized.instructions.length, 0);
  assert.ok(oversized.truncated.has(path.join(project, 'AGENTS.override.md')));

  write('AGENTS.override.md','a'.repeat(48));
  write('nested/AGENTS.md','b'.repeat(48));
  write('nested/deep/AGENTS.md','c');
  const chain=codexStaticAdapter.instructions(makeFiles(project),{...scope,cwd:path.join(project,'nested/deep')},config);
  assert.equal(chain.instructions.length,1);
  assert.ok(chain.truncated.has(path.join(project,'nested/AGENTS.md')));
  assert.ok(chain.omitted?.has(path.join(project,'nested/deep/AGENTS.md')));

  const skills = codexStaticAdapter.skills(makeFiles(project), scope, []);
  const validFact = skills.facts.find(f => f.identity.includes('valid-skill'));
  const mismatchFact = skills.facts.find(f => f.identity.includes('mismatch'));
  assert.equal(validFact?.state, 'present');
  assert.equal(mismatchFact?.state, 'invalid');
});

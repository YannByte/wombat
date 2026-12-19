import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectFiles, type Scope } from '@wombat/workspace';
import { DSH_DEFAULT_INSTRUCTION_MAX_BYTES, dshStaticAdapter, resolveDshProjectRoot } from '../src/static.js';

function makeFiles(project: string) {
  return collectFiles({
    stat: lstatSync as Parameters<typeof collectFiles>[0]['stat'],
    canonical: target => realpathSync(target),
    entries: target => readdirSync(target, { withFileTypes: true }),
    readRegular: target => ({ text: readFileSync(target, 'utf8'), mode: 0o600 }),
  }, project);
}

test('DSH picks nearest .git root, excludes outer instructions/Skills in nested repos and flags boundary uncertainty without .git', t => {
  const outer = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-nested-')));
  t.after(() => rmSync(outer, { recursive: true, force: true }));
  const write = (rel: string, text: string) => {
    const full = path.join(outer, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  mkdirSync(path.join(outer, '.git'));
  write('AGENTS.md', 'Outer repo instructions.');
  write('.dsh/skills/outer-only.md', '---\nname: outer-only\ndescription: Outer Skill.\n---\nOuter.');

  // Nested repository with its own .git marker (file form like worktree/submodule).
  const nested = path.join(outer, 'packages', 'nested');
  const sub = path.join(nested, 'src');
  mkdirSync(sub, { recursive: true });
  write('packages/nested/.git', 'gitdir: ../../.git/modules/nested\n');
  write('packages/nested/AGENTS.md', 'Nested root instructions.');
  write('packages/nested/src/AGENTS.md', 'Subdir instructions.');
  write('packages/nested/.dsh/skills/inner-only.md', '---\nname: inner-only\ndescription: Inner Skill.\n---\nInner.');

  const files = makeFiles(outer);
  const scope: Scope = { project: outer, cwd: sub, agent: 'dsh' };
  const resolved = resolveDshProjectRoot(files, scope);
  assert.equal(resolved.root, nested);
  assert.equal(resolved.markerFound, true);
  assert.equal(resolved.uncertain, false);

  const config = dshStaticAdapter.configuration(files, scope);
  const discovery = dshStaticAdapter.instructions(files, scope, config);
  assert.deepEqual(
    discovery.instructions.map(f => path.relative(outer, f.source).split(path.sep).join('/')),
    ['packages/nested/AGENTS.md', 'packages/nested/src/AGENTS.md'],
  );
  assert.ok(!discovery.instructions.some(f => f.source === path.join(outer, 'AGENTS.md')));

  const skills = dshStaticAdapter.skills(files, scope, []);
  assert.ok(skills.facts.some(f => f.identity.includes('inner-only') && f.state === 'present'));
  assert.ok(!skills.facts.some(f => f.identity.includes('outer-only')));

  // Without any .git marker inside the authorized workspace, DSH falls back to cwd and flags outer-boundary uncertainty.
  const noGit = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-nogit-')));
  t.after(() => rmSync(noGit, { recursive: true, force: true }));
  const cwd = path.join(noGit, 'sub');
  mkdirSync(cwd, { recursive: true });
  writeFileSync(path.join(noGit, 'AGENTS.md'), 'Outer unrooted.');
  writeFileSync(path.join(cwd, 'AGENTS.md'), 'Working dir instructions.');
  const noGitFiles = makeFiles(noGit);
  const noGitScope: Scope = { project: noGit, cwd, agent: 'dsh' };
  const noGitRoot = resolveDshProjectRoot(noGitFiles, noGitScope);
  assert.equal(noGitRoot.root, cwd);
  assert.equal(noGitRoot.markerFound, false);
  assert.equal(noGitRoot.uncertain, true);
  const noGitDiscovery = dshStaticAdapter.instructions(noGitFiles, noGitScope, dshStaticAdapter.configuration(noGitFiles, noGitScope));
  assert.deepEqual(noGitDiscovery.instructions.map(f => f.source), [path.join(cwd, 'AGENTS.md')]);
  assert.equal(noGitDiscovery.uncertain, true);
  assert.ok((noGitDiscovery.gaps?.length ?? 0) > 0);
});

test('DSH deduplicates trimmed content within candidate groups and enforces 65,536-byte rendered chain budget', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-budget-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  mkdirSync(path.join(project, '.git'));
  const write = (rel: string, text: string) => {
    const full = path.join(project, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  write('AGENTS.md', '  Same instruction content.  \n');
  write('CLAUDE.md', '\nSame instruction content.\n\n');
  write('AGENTS.local.md', 'Local distinct guidance.');
  write('CLAUDE.local.md', 'Claude local distinct guidance.');

  const scope: Scope = { project, cwd: project, agent: 'dsh' };
  const files = makeFiles(project);
  const discovery = dshStaticAdapter.instructions(files, scope, dshStaticAdapter.configuration(files, scope));
  assert.deepEqual(
    discovery.instructions.map(f => path.basename(f.source)),
    ['AGENTS.md', 'AGENTS.local.md', 'CLAUDE.local.md'],
  );
  assert.equal(discovery.equivalent.get(path.join(project, 'CLAUDE.md')), path.join(project, 'AGENTS.md'));

  write('AGENTS.md', 'A'.repeat(70000));
  write('CLAUDE.md', 'Different text.');
  const inspect = () => dshStaticAdapter.instructions(makeFiles(project), scope, config);
  const config = dshStaticAdapter.configuration(files, scope);
  const firstOverflow = inspect();
  assert.ok(firstOverflow.omitted?.has(path.join(project, 'AGENTS.md')));
  assert.equal(firstOverflow.truncated.size,0);

  write('AGENTS.md','B'.repeat(35000));
  write('CLAUDE.md','C'.repeat(35000));
  const combined = inspect();
  assert.deepEqual(combined.instructions.map(f=>path.basename(f.source)),['CLAUDE.md','AGENTS.local.md','CLAUDE.local.md']);
  assert.ok(combined.omitted?.has(path.join(project,'AGENTS.md')));

  write('AGENTS.local.md','D'.repeat(70000));
  write('CLAUDE.local.md','D'.repeat(70000));
  const overflow = inspect();
  assert.equal(overflow.instructions.length,0);
  assert.equal(overflow.equivalent.size,0);
  for (const name of ['AGENTS.local.md','CLAUDE.local.md']) assert.ok(overflow.truncated.has(path.join(project,name)));
});

test('DSH validates Skills before duplicate-name precedence, rejects invalid/legacy keys and keeps guidance ignored', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-skills-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  mkdirSync(path.join(project, '.git'));
  const write = (rel: string, text: string) => {
    const full = path.join(project, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };

  // Invalid candidate in .dsh/skills MUST NOT shadow valid candidate in .agents/skills!
  write('.dsh/skills/deploy.md', '---\nname: deploy\ndescription: Broken invocation.\nuser-invocable: "maybe"\n---\nBody.');
  write('.agents/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Valid shared deploy.\ndisable-model-invocation: true\n---\nBody.');

  // Unsupported legacy key rejected and does not shadow valid candidate.
  write('.dsh/skills/audit/SKILL.md', '---\nname: audit\ndescription: Legacy field.\nuserInvocable: false\n---\nBody.');
  write('.agents/skills/audit.md', '---\nname: audit\ndescription: Valid flat audit.\nuser-invocable: false\n---\nBody.');

  // Valid duplicate in .dsh/skills DOES take precedence over .agents/skills.
  write('.dsh/skills/review.md', '---\nname: review\ndescription: Native DSH review.\nuser-invocable: "yes"\ndisable-model-invocation: 0\n---\nBody.');
  write('.agents/skills/review/SKILL.md', '---\nname: review\ndescription: Shared review.\n---\nBody.');

  // Top-level directory guidance without frontmatter is ignored (not invalid!).
  write('.dsh/skills/README.md', '# Skills Directory\n\nThis file documents skills.\n');

  const scope: Scope = { project, cwd: project, agent: 'dsh' };
  const result = dshStaticAdapter.skills(makeFiles(project), scope, []);

  const invalidDeploy = result.facts.find(f => f.evidence[0]?.source === path.join(project, '.dsh/skills/deploy.md'));
  const validDeploy = result.facts.find(f => f.evidence[0]?.source === path.join(project, '.agents/skills/deploy/SKILL.md'));
  assert.equal(invalidDeploy?.state, 'invalid');
  assert.equal(validDeploy?.state, 'present');
  assert.equal(validDeploy?.evidence.length, 1); // NOT shadowed by invalidDeploy!
  assert.deepEqual(result.invocation?.get(path.join(project, '.agents/skills/deploy/SKILL.md')), {
    userInvocable: true,
    modelInvocable: false,
  });

  const legacyAudit = result.facts.find(f => f.evidence[0]?.source === path.join(project, '.dsh/skills/audit/SKILL.md'));
  const validAudit = result.facts.find(f => f.evidence[0]?.source === path.join(project, '.agents/skills/audit.md'));
  assert.equal(legacyAudit?.state, 'invalid');
  assert.match(legacyAudit?.detail ?? '', /legacy field "userInvocable"/);
  assert.equal(validAudit?.state, 'present');
  assert.deepEqual(result.invocation?.get(path.join(project, '.agents/skills/audit.md')), {
    userInvocable: false,
    modelInvocable: true,
  });

  assert.deepEqual(result.invocation?.get(path.join(project,'.dsh/skills/review.md')),
    {userInvocable:true,modelInvocable:true});
  const sharedReview = result.facts.find(f => f.evidence[0]?.source === path.join(project, '.agents/skills/review/SKILL.md'));
  assert.equal(sharedReview?.state, 'present');
  assert.match(sharedReview?.detail ?? '', /takes precedence/);
  assert.deepEqual(result.overrides, [[path.join(project, '.dsh/skills/review.md'), path.join(project, '.agents/skills/review/SKILL.md')]]);

  const readme = result.facts.find(f => f.evidence[0]?.source === path.join(project, '.dsh/skills/README.md'));
  assert.equal(readme?.state, 'irrelevant');
  assert.ok(result.ignored?.has(path.join(project, '.dsh/skills/README.md')));
});

test('DSH reports uncertainty for dynamic patches, unconfirmed Hooks and unconfirmed permissions', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-dsh-uncertain-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  mkdirSync(path.join(project, '.git'));
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ dsh: { bundle: { patch: './patch.yml' } } }));
  writeFileSync(path.join(project, 'patch.yml'), "- insert:\n    - name: dynamic\n      config: !!js (() => { throw new Error('must not run') })()\n");

  const scope: Scope = { project, cwd: project, agent: 'dsh' };
  const files = makeFiles(project);
  const bundleFacts = dshStaticAdapter.bundle!(files, scope, files.file(path.join(project, 'package.json')));
  assert.equal(bundleFacts[0]?.state, 'unknown');
  assert.match(bundleFacts[0]?.detail ?? '', /unconfirmed/i);

  const observations = dshStaticAdapter.observe(files, scope, [], [], { hook: 'SessionStart', operations: ['shell'] });
  assert.equal(observations.find(o => o.kind === 'hook')?.status, undefined);
  assert.equal(observations.find(o => o.kind === 'policy')?.decision, undefined);
});

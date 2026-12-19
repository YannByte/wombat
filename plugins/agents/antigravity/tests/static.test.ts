import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectFiles, type Scope } from '@wombat/workspace';
import {
  ANTIGRAVITY_DEFAULT_INSTRUCTION_MAX_BYTES,
  antigravityStaticAdapter,
  resolveAntigravityProjectRoot,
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

test('Antigravity resolves .git root, flags missing outer root, discovers rules and detects cycles/truncation', t => {
  const { project, write } = makeWorkspace(t);
  const sub = path.join(project, 'packages', 'app');
  mkdirSync(sub, { recursive: true });

  // Without .git marker, outer root boundary is unconfirmed.
  const withoutGit = resolveAntigravityProjectRoot(makeFiles(project), { project, cwd: sub, agent: 'antigravity' });
  assert.equal(withoutGit.uncertain, true);
  assert.equal(withoutGit.root, sub);

  // Add .git at repo root.
  mkdirSync(path.join(project, '.git'), { recursive: true });
  write('GEMINI.md', 'Root Gemini rules\n@[Extra](docs/a.md)\n');
  write('AGENTS.md', 'Root Agents rules\n');
  write('docs/a.md', 'Rule A\n@[Back](b.md)\n');
  write('docs/b.md', 'Rule B\n@[Loop](../GEMINI.md)\n');
  write('.agents/rules/always.md', 'x'.repeat(ANTIGRAVITY_DEFAULT_INSTRUCTION_MAX_BYTES + 200));
  write('.agents/rules/on-demand.md', '---\ntrigger: model_decision\ndescription: On demand\n---\nConditional rule.\n');
  write('.agents/plugins/team/plugin.json', JSON.stringify({ name: 'team' }));
  write('.agents/plugins/team/rules/AGENTS.md', 'Plugin rule.\n');
  write('.agents/plugins/off/plugin.json', JSON.stringify({ name: 'off', disabled: true }));
  write('.agents/plugins/off/rules/AGENTS.md', 'Disabled plugin rule.\n');

  const scope: Scope = { project, cwd: sub, agent: 'antigravity' };
  const files = makeFiles(project);
  const resolvedRoot = resolveAntigravityProjectRoot(files, scope);
  assert.equal(resolvedRoot.root, project);
  assert.equal(resolvedRoot.uncertain, false);

  const config = antigravityStaticAdapter.configuration(files, scope);
  const discovery = antigravityStaticAdapter.instructions(files, scope, config);
  const rels = discovery.instructions.map(f => path.relative(project, f.source).split(path.sep).join('/'));
  assert.ok(rels.includes('GEMINI.md'));
  assert.ok(rels.includes('AGENTS.md'));
  assert.ok(rels.includes('.agents/rules/always.md'));
  assert.ok(rels.includes('.agents/rules/on-demand.md'));
  assert.ok(rels.includes('.agents/plugins/team/rules/AGENTS.md'));
  assert.ok(!rels.includes('.agents/plugins/off/rules/AGENTS.md'));

  // Over-24KB rule is marked truncated.
  assert.ok(discovery.truncated.has(path.join(project, '.agents/rules/always.md')));

  // Rule include cycle is detected as invalid.
  const imported = antigravityStaticAdapter.imports!(files, project, [files.file(path.join(project, 'GEMINI.md'))]);
  assert.ok(imported.facts.some(fact => fact.state === 'invalid' && /cycle/i.test(fact.detail)));
});

test('Antigravity flags aggregate 20,000-token always-on rules budget uncertainty', t => {
  const { project, write } = makeWorkspace(t);
  mkdirSync(path.join(project, '.git'), { recursive: true });
  for (let i = 0; i < 4; i++) {
    write(`.agents/rules/r${i}.md`, 'a'.repeat(20000));
  }
  const scope: Scope = { project, cwd: project, agent: 'antigravity' };
  const files = makeFiles(project);
  const config = antigravityStaticAdapter.configuration(files, scope);
  const discovery = antigravityStaticAdapter.instructions(files, scope, config);
  assert.equal(discovery.uncertain, true);
  assert.ok(discovery.gaps?.some(g => g.includes('20,000-token')));
});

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
  const result = antigravityStaticAdapter.skills(files, scope, []);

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

test('Antigravity validates Plugins, Hooks and MCP configs and keeps runtime observations unconfirmed without receipts', t => {
  const { project, write } = makeWorkspace(t);
  mkdirSync(path.join(project, '.git'), { recursive: true });

  write('.agents/hooks.json', JSON.stringify({
    'lint-gate': {
      PreToolUse: [
        {
          matcher: 'run_command',
          hooks: [{ type: 'command', command: './scripts/lint.sh', timeout: 10 }],
        },
      ],
      Stop: [{ command: './scripts/stop.sh' }],
      BadEvent: [{ command: './scripts/bad.sh' }],
    },
  }));
  write('.agents/mcp_config.json', JSON.stringify({
    mcpServers: {
      local: { command: 'node', args: ['server.js'] },
      remote: { url: 'https://example.com/mcp' },
    },
  }));
  write('.agents/plugins/legacy/plugin.json', JSON.stringify({ name: 'legacy' }));
  write('.agents/plugins/legacy/hooks/hooks.json', JSON.stringify({}));
  write('.agents/plugins/legacy/mcp_config.json', JSON.stringify({
    mcpServers: { old: { url: 'https://example.com/sse' } },
  }));

  const scope: Scope = { project, cwd: project, agent: 'antigravity' };
  const files = makeFiles(project);
  const config = antigravityStaticAdapter.configuration(files, scope);

  assert.ok(config.hooks.some(h => h.name.startsWith('lint-gate/PreToolUse') && h.valid && h.supported));
  assert.ok(config.hooks.some(h => h.name.startsWith('lint-gate/Stop') && h.valid && h.supported));
  assert.ok(config.hooks.some(h => h.name.startsWith('lint-gate/BadEvent') && !h.supported));

  // Root hooks.json notes fail-open default.
  const rootHooksFact = config.facts.find(f => f.evidence[0]?.source.endsWith('.agents/hooks.json'));
  assert.match(rootHooksFact?.detail ?? '', /fail open/i);

  // Nested hooks/hooks.json inside a native plugin is rejected.
  const nestedHooksFact = config.facts.find(f => f.evidence[0]?.source.endsWith('legacy/hooks/hooks.json'));
  assert.equal(nestedHooksFact?.state, 'invalid');

  // Legacy SSE MCP server is rejected while valid stdio + Streamable HTTP passes.
  const rootMcpFact = config.facts.find(f => f.evidence[0]?.source.endsWith('.agents/mcp_config.json'));
  assert.equal(rootMcpFact?.state, 'present');
  const legacyMcpFact = config.facts.find(f => f.evidence[0]?.source.endsWith('legacy/mcp_config.json'));
  assert.equal(legacyMcpFact?.state, 'invalid');

  // Without runtime observation evidence, hook and policy status stay undefined.
  const obs = antigravityStaticAdapter.observe(files, scope, config.hooks, config.records, {
    hook: 'lint-gate',
    operations: ['command(git status)'],
  });
  assert.equal(obs.find(o => o.kind === 'hook')?.declared, true);
  assert.equal(obs.find(o => o.kind === 'hook')?.status, undefined);
  assert.equal(obs.find(o => o.kind === 'policy')?.decision, undefined);
});

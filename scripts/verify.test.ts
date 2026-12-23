import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verify } from './verify.ts';

test('verification runs the requested stages in order and checks whitespace last', () => {
  for (const [scope, scripts] of Object.entries({
    repository: ['repo:check'],
    packages: ['build', 'typecheck'],
    full: ['build', 'typecheck', 'contracts:check', 'test', 'repo:check'],
  })) {
    const calls: string[][] = [];
    const completed = verify(scope, ({ program, args }) => { calls.push([program, ...args]); });
    assert.deepEqual(calls, [...scripts.map(script => ['corepack', 'pnpm', 'run', script]), ['git', 'diff', '--check']]);
    assert.deepEqual(completed, calls.map(call => call.join(' ')));
  }
});

test('a contract failure stops full verification and preserves completed stages', () => {
  const calls: string[] = [];
  assert.throws(() => verify('full', ({ args }) => {
    calls.push(args.join(' '));
    if (args.includes('contracts:check')) throw new Error('contract mismatch');
  }), /Stopped at corepack pnpm run contracts:check; completed: corepack pnpm run build, corepack pnpm run typecheck/);
  assert.deepEqual(calls, ['pnpm run build', 'pnpm run typecheck', 'pnpm run contracts:check']);
});

test('missing or invalid scopes fail before dispatch, including outside the repository', () => {
  const script = fileURLToPath(new URL('./verify.ts', import.meta.url));
  for (const args of [[], ['--scope', 'unknown'], ['--scope', 'constructor']]) {
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 10000, maxBuffer: 16384,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Expected --scope/);
    assert.equal(result.stdout, '');
  }
});

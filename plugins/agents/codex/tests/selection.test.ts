import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, realpath, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mount, runRequest, readSessions, readSessionsFor, selectAgent, sessionsFor, type SessionProvider } from '@wombat/runtime';
import { codexPlugin } from '../src/plugin.js';
import { listModels } from '../src/models.js';
import { codexSource } from '../src/source.js';

test('selection cannot carry a model across products or settings across models', () => {
  const execution = { agent: 'codex', model: 'task', effort: 'medium', speed: 'fast' } as const;
  assert.deepEqual(selectAgent(execution, {}), execution);
  assert.throws(() => selectAgent(execution, { agent: 'dsh' }), { code: 'INVALID_ARGUMENT' });
  assert.deepEqual(selectAgent(execution, { agent: 'dsh', model: 'task' }),
    { agent: 'dsh', model: 'task', effort: undefined, speed: undefined });
  assert.deepEqual(selectAgent(execution, { model: 'writer', effort: 'high' }),
    { agent: 'codex', model: 'writer', effort: 'high', speed: undefined });
});

test('a separately injected read-only Agent can propose without access to the executing Agent', async () => {
  const calls: string[] = [];
  const adapter: SessionProvider = {
    async bind(access, _home, _cwd, model) {
      calls.push(access, model);
      return { binary: 'test', version: '1', isolation: 'isolated' };
    },
    async open() { throw new Error('Unexpected session'); },
  };
  await runRequest(undefined, async ctx => {
    await mount(ctx, [codexPlugin]);
    const readonly = { readOnly: readSessions(adapter) };
    await mount(ctx, [
      { name: 'agent.dsh', revision: 1, apply(scope: typeof ctx) { scope.provide('agent.dsh', readonly); } },
      sessionsFor('evaluation','codex', { models: ['task'] }),
      readSessionsFor('dsh', {consumer:'improvement',role:'proposal',port:'readAgent'}, { models: ['writer'] }),
      readSessionsFor('codex', {consumer:'evaluation',role:'review',port:'reviewAgent'}, { models: ['grader'] }),
    ]);
    assert.equal(ctx.readAgent('codex'), undefined);
    assert.equal(ctx.reviewAgent('dsh'), undefined);
    assert.equal(ctx.agentSessions.session('dsh'), undefined);
    assert.equal(ctx.sessionChecks.binding('dsh'), undefined);
    assert.ok(ctx.agentSessions.session('codex'));
    await ctx.readAgent('dsh')!.bind('home', 'cwd', 'writer', ctx.requestSignal);
    assert.deepEqual(calls, ['read-only', 'writer']);
  });
});

test('model discovery refuses repeated cursors and keeps an unknown tier distinct from unsupported', async () => {
  const model = { model: 'task', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] };
  const rows = await listModels({ request: async () => ({ data: [model, { ...model, model: 'writer', serviceTiers: [] }] }) });
  assert.deepEqual(rows.map(row => row.fast), ['unknown', 'unsupported']);
  await assert.rejects(listModels({ request: async () => ({ data: [], nextCursor: 'stuck' }) }), { code: 'NATIVE_PROTOCOL_ERROR' });
});

test('Codex task source selects one user turn, retains tool results and checks the workspace', async t => {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'wombat-codex-source-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const cwd = path.join(home, 'project');
  await mkdir(cwd);
  const dir = path.join(home, 'CODEX_HOME', 'sessions');
  await mkdir(dir, { recursive: true });
  const old = process.env.CODEX_HOME;
  process.env.CODEX_HOME = path.dirname(dir);
  t.after(() => { if (old === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = old; });
  const rows = [
    { type: 'session_meta', payload: { id: 's', cwd } },
    { type: 'event_msg', payload: { type: 'user_message', message: 'earlier' } },
    { type: 'event_msg', payload: { type: 'user_message', message: 'selected' } },
    { type: 'response_item', payload: { type: 'function_call_output', output: 'result' } },
    { type: 'response_item', payload: { type: 'reasoning', text: 'private' } },
  ];
  await writeFile(path.join(dir, 'log.jsonl'), rows.map(r => JSON.stringify(r)).join('\n'));
  const signal = new AbortController().signal;
  await assert.rejects(codexSource.resolve(cwd, 'log.jsonl', signal));
  await assert.rejects(codexSource.resolve(home, 'log.jsonl#2', signal));
  await symlink(path.join(dir, 'log.jsonl'), path.join(dir, 'alias.jsonl'));
  await assert.rejects(codexSource.resolve(cwd, 'alias.jsonl#2', signal));
  const record = await codexSource.resolve(cwd, 'log.jsonl#2', signal);
  assert.equal(record.prompt, 'selected');
  const trace = Buffer.from(record.trace).toString();
  assert.match(trace, /result/);
  assert.doesNotMatch(trace, /earlier|private/);
});

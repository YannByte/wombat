import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { antigravitySource } from '../src/source.js';

function withTempHome(t: test.TestContext) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-source-')));
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-proj-')));
  const other = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-agy-other-')));
  const prevHome = process.env.ANTIGRAVITY_HOME;
  process.env.ANTIGRAVITY_HOME = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.ANTIGRAVITY_HOME;
    else process.env.ANTIGRAVITY_HOME = prevHome;
    rmSync(root, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  });
  return { root, project, other };
}

test('Antigravity TaskSource reads selected turn, verifies project ownership and strips private reasoning', async t => {
  const { root, project } = withTempHome(t);
  const rel = 'antigravity/brain/conv-1/.system_generated/logs/transcript.jsonl';
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, [
    JSON.stringify({ type: 'init', conversationId: 'conv-1', workspacePaths: [project] }),
    JSON.stringify({
      type: 'user',
      conversationId: 'conv-1',
      content: [{ type: 'text', text: 'First task prompt' }],
    }),
    JSON.stringify({
      type: 'assistant',
      conversationId: 'conv-1',
      content: [
        { type: 'thinking', text: 'secret internal reasoning' },
        { type: 'text', thought: true, text: 'also hidden thought' },
        { type: 'text', text: 'Visible answer 1' },
      ],
    }),
    JSON.stringify({ type: 'result', conversationId: 'conv-1', status: 'SUCCESS' }),
    JSON.stringify({ type: 'user', conversationId: 'conv-1', text: 'Second task prompt' }),
    JSON.stringify({ type: 'assistant', conversationId: 'conv-1', content: [{ type: 'text', text: 'Visible answer 2' }] }),
  ].join('\n') + '\n');

  const controller = new AbortController();
  // Multi-turn log requires explicit #turn selector.
  await assert.rejects(
    antigravitySource.resolve(project, rel, controller.signal),
    { code: 'INVALID_ARGUMENT' },
  );

  const resolved = await antigravitySource.resolve(project, `${rel}#1`, controller.signal);
  assert.equal(resolved.agent, 'antigravity');
  assert.equal(resolved.prompt, 'First task prompt');
  assert.deepEqual(resolved.gaps, ['NATIVE_COVERAGE_UNCONFIRMED']);
  const traceText = new TextDecoder().decode(resolved.trace);
  assert.ok(traceText.includes('Visible answer 1'));
  assert.ok(!traceText.includes('secret internal reasoning'));
  assert.ok(!traceText.includes('also hidden thought'));

  const second = await antigravitySource.resolve(project, `${rel}#2`, controller.signal);
  assert.equal(second.prompt, 'Second task prompt');
});

test('Antigravity TaskSource rejects cross-project logs, missing workspace bindings and mismatched conversation IDs', async t => {
  const { root, project, other } = withTempHome(t);
  const controller = new AbortController();

  const writeLog = (rel: string, rows: object[]) => {
    const file = path.join(root, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    return rel;
  };

  const crossProject = writeLog('antigravity-cli/cross.jsonl', [
    { type: 'init', conversationId: 'c-1', cwd: other },
    { type: 'user', conversationId: 'c-1', text: 'Wrong project' },
  ]);
  await assert.rejects(antigravitySource.resolve(project, crossProject, controller.signal), { code: 'INVALID_ARGUMENT' });

  const unbound = writeLog('antigravity-cli/unbound.jsonl', [
    { type: 'user', conversationId: 'c-2', text: 'No cwd or workspacePaths' },
  ]);
  await assert.rejects(antigravitySource.resolve(project, unbound, controller.signal), { code: 'INVALID_ARGUMENT' });

  const mixed = writeLog('antigravity-cli/mixed.jsonl', [
    { type: 'init', conversationId: 'c-3', cwd: project },
    { type: 'user', conversationId: 'c-4', text: 'Mismatched ID' },
  ]);
  await assert.rejects(antigravitySource.resolve(project, mixed, controller.signal), { code: 'INVALID_ARGUMENT' });
});

test('Antigravity history requires a terminal record and one verified workspace',async t=>{
  const {root,project,other}=withTempHome(t);
  const signal=new AbortController().signal;
  const file=path.join(root,'record.jsonl');
  const rows=[{type:'init',conversationId:'task',workspacePaths:[project]},
    {type:'user',text:'Run tests'},{type:'tool_result',content:'result /my/project',toolCall:{callId:'a'}},...['running','finished'].map(status=>({type:'step_update',stepIdx:1,status})),
    {type:'result',status:'SUCCESS',timestamp:new Date(1000).toISOString()}];
  const write=()=>writeFileSync(file,rows.map(r=>JSON.stringify(r)).join('\n'));
  write();
  const result=await antigravitySource.history.window(project,1000,1001,signal);
  assert.equal(result.records.length,1);
  assert.equal(result.records[0].events.find(e=>e.phase==='response')?.output,'result /my/project');
  assert.equal(result.records[0].events.filter(e=>e.step==='1').length,2);
  assert.equal((await antigravitySource.history.window(project,0,1000,signal)).records.length,0);
  if('workspacePaths' in rows[0])rows[0].workspacePaths?.push(other);write();
  assert.equal((await antigravitySource.history.window(project,0,1001,signal)).records.length,0);
});

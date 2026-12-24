import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, realpath, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { zstdCompressSync } from 'node:zlib';
import { dshSource } from '../src/source.js';

test('DSH task source selects one user turn, retains tool results and checks the workspace', async t => {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'wombat-dsh-source-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const cwd = path.join(home, 'project');
  await mkdir(cwd);
  const dir = path.join(home, 'DSH_HOME', 'sessions');
  await mkdir(dir, { recursive: true });
  const old = process.env.DSH_HOME;
  process.env.DSH_HOME = path.dirname(dir);
  t.after(() => { if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old; });
  const user = (text: string) => ({ type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text }] } });
  const rows = [
    { type: 'session', id: 's', cwd, isSeeded: false },
    ...[
      user('earlier'),
      user('selected'),
      { type: 'user/message', data: { source: { kind: 'inject' }, content: 'private' } },
      { type: 'tool/result', data: { message: { content: 'result' } } },
      { type: 'assistant/message', data: { stream: ['private'], message: { content: [{ type: 'reasoning', text: 'private' }] } } },
    ].map((row, seq) => ({ ...row, seq })),
  ];
  const bytes = Buffer.concat(rows.map(r => zstdCompressSync(Buffer.from(JSON.stringify(r)+'\n'))));
  await writeFile(path.join(dir, 'log.jsonl.zstd'), bytes);
  const signal = new AbortController().signal;
  await assert.rejects(dshSource.resolve(cwd, 'log.jsonl.zstd', signal));
  await assert.rejects(dshSource.resolve(home, 'log.jsonl.zstd#2', signal));
  await symlink(path.join(dir, 'log.jsonl.zstd'), path.join(dir, 'alias.jsonl.zstd'));
  await assert.rejects(dshSource.resolve(cwd, 'alias.jsonl.zstd#2', signal));
  const record = await dshSource.resolve(cwd, 'log.jsonl.zstd#2', signal);
  assert.equal(record.prompt, 'selected');
  const trace = Buffer.from(record.trace).toString();
  assert.match(trace, /result/);
  assert.doesNotMatch(trace, /earlier|private/);
  const history=[
    {type:'turn/start',data:{turn:1}},user('Run tests'),
    {type:'tool/call',data:{callId:'one',name:'bash',arguments:JSON.stringify({command:'npm test'})}},
    user('Additional material'),
    {type:'job/settled',data:{kind:'bash',status:'completed',toolCall:{callId:'one'},detail:'exit code: 1'}},
    {type:'turn/end',time:new Date(1000).toISOString(),data:{turn:1,reason:{kind:'completed'}}},
  ].map((event,seq)=>({...event,seq}));
  const save=()=>writeFile(path.join(dir,'history.jsonl'),[rows[0],...history].map(r=>JSON.stringify(r)).join('\n'));
  await save();
  const window=await dshSource.history.window(cwd,1000,1001,signal);
  assert.equal(window.records.length,1);
  assert.equal(window.records[0].events.find(e=>e.phase==='result')?.output,'exit code: 1');
  assert.equal(window.records[0].events.find(e=>e.phase==='result')?.exit,1);
  history.splice(2,1);await save();
  await assert.rejects(dshSource.history.selected(cwd,'history.jsonl',signal));
});

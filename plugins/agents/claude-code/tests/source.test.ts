import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, realpath, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { claudeSource } from '../src/source.js';

test('Claude Code task source selects one user turn, retains tool results and checks the workspace', async t => {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'wombat-claude-source-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const cwd = path.join(home, 'project');
  await mkdir(cwd);
  const dir = path.join(home, 'CLAUDE_CONFIG_DIR', 'projects');
  await mkdir(dir, { recursive: true });
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = path.dirname(dir);
  t.after(() => { if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = old; });
  const claude = (content: unknown) => ({ sessionId: 's', type: 'user', cwd, message: { content } });
  const rows = [
    claude('earlier'),
    claude('selected'),
    {type:'assistant',cwd,sessionId:'s',message:{content:[{type:'tool_use',id:'t1',name:'Bash',input:{command:'npm test'}}]}},
    claude([{ type: 'tool_result', tool_use_id:'t1', is_error:true, content: 'result' }]),
    { type: 'assistant', cwd, sessionId: 's', message: { content: [{ type: 'thinking', thinking: 'private' }] } },
  ];
  await writeFile(path.join(dir, 'log.jsonl'), rows.map(r => JSON.stringify(r)).join('\n'));
  const signal = new AbortController().signal;
  await assert.rejects(claudeSource.resolve(cwd, 'log.jsonl', signal));
  await assert.rejects(claudeSource.resolve(home, 'log.jsonl#2', signal));
  await symlink(path.join(dir, 'log.jsonl'), path.join(dir, 'alias.jsonl'));
  await assert.rejects(claudeSource.resolve(cwd, 'alias.jsonl#2', signal));
  const record = await claudeSource.resolve(cwd, 'log.jsonl#2', signal);
  const {records:[excerpt]}=await claudeSource.history.selected(cwd,'log.jsonl#2',signal);
  assert.equal(excerpt.ended,undefined);
  assert.equal(excerpt.events.find(e=>e.phase==='response')?.output,'result');
  assert.deepEqual(excerpt.events.filter(e=>e.call).map(e=>[e.phase,e.call,e.transport]),
    [['request','t1',undefined],['response','t1','failure']]);
  assert.equal((await claudeSource.history.window(cwd,0,Date.now(),signal)).records.length,0);
  assert.equal(record.prompt, 'selected');
  const trace = Buffer.from(record.trace).toString();
  assert.match(trace, /result/);
  assert.doesNotMatch(trace, /earlier|private/);
});

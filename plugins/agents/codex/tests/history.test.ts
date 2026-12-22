import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {codexSource} from '../src/source.js';

test('modern turns, duplicate user channels, command responses and unclosed boundaries',async t=>{
  const home=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-history-')));
  const env=process.env;
  process.env={...env,CODEX_HOME:home};
  t.after(()=>{process.env=env;rmSync(home,{recursive:true,force:true});});
  const dir=path.join(home,'sessions');
  mkdirSync(dir);
  const timestamp=new Date(2000).toISOString();
  const event=(type:string,turn_id:string)=>({type:'event_msg',payload:{type,turn_id},timestamp});
  const user=(text:string)=>({type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}});
  const rows=[
    {type:'session_meta',payload:{id:'one',cwd:home,cli_version:'v1'}},
    event('task_started','a'),user('# AGENTS.md instructions for example'),user('<environment_context>'),user('Run tests'),
    {type:'response_item',payload:{type:'function_call',call_id:'q',arguments:'{"cmd":"npm test"}'}},
    {type:'response_item',payload:{type:'function_call_output',call_id:'q',output:'Chunk ID: abc\nWall time: 1s\nProcess exited with code 1\n'}},
    event('task_complete','a'),event('task_started','b'),user('Second'),
    {type:'event_msg',payload:{type:'user_message',message:'Second'}},event('turn_aborted','b'),
    event('task_started','c'),user('Still running'),
  ];
  writeFileSync(path.join(dir,'one.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  const signal=new AbortController().signal;
  const {records,excluded}=await codexSource.history.window(home,0,3000,signal);
  assert.deepEqual(records.map(r=>[r.goal,r.outcome]),[['Run tests','completed'],['Second','aborted']]);
  assert.deepEqual(records.map(r=>r.events.filter(e=>e.phase==='context').length),[1,1]);
  assert.equal(records[0].events.find(e=>e.phase==='response')?.exit,1);
  assert.equal(excluded.ACTIVE,1);
  assert.equal((await codexSource.history.selected(home,'one.jsonl#1',signal)).records[0].goal,'Run tests');
});

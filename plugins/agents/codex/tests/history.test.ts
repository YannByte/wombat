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
  const child=[{type:'session_meta',payload:{id:'child',cwd:home,source:{subAgent:{}}}},...rows.slice(1)];
  writeFileSync(path.join(dir,'child.jsonl'),child.map(r=>JSON.stringify(r)).join('\n'));
  const batch=await codexSource.history.window(home,0,3000,signal);
  assert.equal(batch.excluded.TRIAL_OR_SUBAGENT,1);
  assert.equal(batch.records.length,2);
  assert.equal((await codexSource.history.selected(home,'one.jsonl#1',signal)).records[0].goal,'Run tests');
});

test('history limits describe coverage once and a narrower window or selection can recover later records',async t=>{
  const home=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-history-limit-')));
  const env=process.env;
  process.env={...env,CODEX_HOME:home};
  t.after(()=>{process.env=env;rmSync(home,{recursive:true,force:true});});
  const dir=path.join(home,'sessions');
  mkdirSync(dir);
  const history=codexSource.history,signal=new AbortController().signal;
  const rows:object[]=[{type:'session_meta',payload:{id:'session',cwd:home}}];
  for(let n=0;n<2050;n++){
    const turn_id=String(n);
    rows.push({type:'event_msg',payload:{type:'task_started',turn_id}},
      {type:'event_msg',payload:{type:'user_message',message:'Run tests '+n}},
      {type:'event_msg',timestamp:new Date(n+1000).toISOString(),payload:{type:'task_complete',turn_id}});
  }
  writeFileSync(path.join(dir,'large.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  const full=await history.window(home,0,4000,signal);
  assert.equal(full.records.length,2048);
  assert.deepEqual(full.excluded,{DISCOVERY_LIMIT:1,TASK_LIMIT:1});
  const later=await history.window(home,3048,4000,signal);
  assert.equal(later.records.length,2);
  assert.equal(later.excluded.DISCOVERY_LIMIT,undefined);
  assert.equal(new Set([...full.records,...later.records].map(r=>r.id)).size,2050);
  const selected=await history.selected(home,'large.jsonl#2050',signal);
  assert.equal(selected.records[0].goal,later.records[1].goal);
});

test('Codex correlates asynchronous completion only within the originating session and thread',async t=>{
  const home=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-history-')));
  const env=process.env;
  process.env={...env,CODEX_HOME:home};
  t.after(()=>{process.env=env;rmSync(home,{recursive:true,force:true});});
  mkdirSync(path.join(home,'sessions'));
  const item=(type:string,call_id:string,data:object,thread_id='one')=>({type:'response_item',payload:{type,call_id,...data,thread_id}});
  const rows=[
    {type:'session_meta',payload:{id:'one',cwd:home}},
    {type:'event_msg',payload:{type:'user_message',message:'Build the app'}},
    item('function_call','a',{name:'exec_command',arguments:{cmd:'make build'}}),
    item('function_call_output','a',{output:'Chunk ID: a\nWall time: 0s\nProcess running with session ID 42\n'}),
    item('function_call','b',{name:'write_stdin',arguments:{session_id:42}},'two'),
    item('function_call_output','b',{output:'Exit code: 0\n'},'two'),
    item('function_call','c',{name:'write_stdin',arguments:{session_id:42}}),
    item('function_call_output','c',{output:'Process exited with code 1\nOutput:\nError: ENOENT'}),
  ];
  writeFileSync(path.join(home,'sessions','async.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  const {records:[record]}=await codexSource.history.selected(home,'async.jsonl#1',new AbortController().signal);
  assert.deepEqual(record.events.filter(e=>e.phase==='response').map(e=>[e.call,e.exit]),[['a',undefined],['b',0],['a',1]]);
  assert.equal(record.events.at(-1)?.diagnostic?.summary,'ENOENT');
  const block=(value:object)=>({type:'input_text',text:JSON.stringify(value)});
  const wrapper=(id:string,input:string,...output:object[])=>[
    item('custom_tool_call',id,{name:'exec',input}),
    item('custom_tool_call_output',id,{output:[{type:'input_text',text:'Script completed\n'},...output]})];
  const run='text(await tools.exec_command({"cmd":"npm test"}))';
  const failure=block({exit_code:1,output:'Error'});
  const cases=[...rows.slice(0,2),
    ...wrapper('start',run,block({session_id:10,output:''})),
    ...wrapper('poll','text(await tools.write_stdin({"session_id":10,"chars":""}))',failure),
    ...wrapper('static','text(await tools.exec_command({cmd:`npm test`, workdir:"frontend", yield_time_ms:10, tty:false,}))',failure),
    ...wrapper('expression','text(await tools.exec_command({cmd:"npm " + suite}))',failure),
    ...wrapper('template','text(await tools.exec_command({cmd:`npm ${suite}`}))',failure),
    ...wrapper('computed','text(await tools.exec_command({cmd:"npm test", workdir:getDir()}))',failure),
    ...wrapper('duplicate','text(await tools.exec_command({cmd:"npm test", "cmd":"other"}))',failure),
    ...wrapper('conflict',run,block({exit_code:1,exitCode:0,output:'ok'})),
    ...wrapper('saved','text(JSON.stringify(oldResult))',failure),
    ...wrapper('batch',run+';'+run,failure),
    ...wrapper('ambiguous',run,failure,failure),
    ...wrapper('unbound','text(previous)',failure),
    ...wrapper('printed',run,block({exit_code:0,output:failure.text}))];
  writeFileSync(path.join(home,'sessions','wrapped.jsonl'),cases.map(r=>JSON.stringify(r)).join('\n'));
  const {records:[wrapped]}=await codexSource.history.selected(home,'wrapped.jsonl#1',new AbortController().signal);
  assert.equal(wrapped.events.find(e=>e.call==='static'&&e.phase==='request')?.directory,'frontend');
  assert.deepEqual(wrapped.events.filter(e=>e.phase==='response').map(e=>[e.call,e.exit]),
    [['start',undefined],['start',1],['static',1],['expression',undefined],['template',undefined],['computed',undefined],
      ['duplicate',undefined],['conflict',undefined],['saved',undefined],['batch',undefined],['ambiguous',undefined],['unbound',undefined],['printed',0]]);
});

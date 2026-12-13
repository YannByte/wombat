import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,realpath,rm,symlink} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {zstdCompressSync} from 'node:zlib';
import {codexSource} from '../src/codex/source.js';
import {dshSource} from '../src/dsh/source.js';
import {claudeSource} from '../src/claude-code/source.js';

test('native task sources select one user turn, retain tool results and check the workspace',async t=>{
  const home=await realpath(await mkdtemp(path.join(tmpdir(),'wombat-source-')));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const cwd=path.join(home,'project');
  await mkdir(cwd);
  const signal=new AbortController().signal;
  const user=(text:string)=>({type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}]}});
  const claude=(content:unknown)=>({sessionId:'s',type:'user',cwd,message:{content}});
  const codex=(message:string)=>({type:'event_msg',payload:{type:'user_message',message}});
  const fixtures=[
    {source:codexSource,env:'CODEX_HOME',root:'sessions',rows:[
      {type:'session_meta',payload:{id:'s',cwd}},codex('earlier'),codex('selected'),
      {type:'response_item',payload:{type:'function_call_output',output:'result'}},
      {type:'response_item',payload:{type:'reasoning',text:'private'}},
    ]},
    {source:claudeSource,env:'CLAUDE_CONFIG_DIR',root:'projects',rows:[
      claude('earlier'),claude('selected'),claude([{type:'tool_result',content:'result'}]),
      {type:'assistant',cwd,sessionId:'s',message:{content:[{type:'thinking',thinking:'private'}]}},
    ]},
    {source:dshSource,env:'DSH_HOME',root:'sessions',rows:[
      {type:'session',id:'s',cwd,isSeeded:false},
      ...[user('earlier'),user('selected'),{type:'user/message',data:{source:{kind:'inject'},content:'private'}},
        {type:'tool/result',data:{message:{content:'result'}}},
        {type:'assistant/message',data:{stream:['private'],message:{content:[{type:'reasoning',text:'private'}]}}},
      ].map((row,seq)=>({...row,seq})),
    ]},
  ];
  for (const {source,env,root,rows} of fixtures) {
    const old=process.env[env];
    const dir=path.join(home,env,root);
    await mkdir(dir,{recursive:true});
    process.env[env]=path.dirname(dir);
    try {
      const file=source===dshSource?'log.jsonl.zstd':'log.jsonl';
      const bytes=Buffer.from(rows.map(row=>JSON.stringify(row)).join('\n'));
      await writeFile(path.join(dir,file),source===dshSource?zstdCompressSync(bytes):bytes);
      await assert.rejects(source.resolve(cwd,file,signal));
      await assert.rejects(source.resolve(home,file+'#2',signal));
      await symlink(path.join(dir,file),path.join(dir,'alias.jsonl'));
      await assert.rejects(source.resolve(cwd,'alias.jsonl#2',signal));
      const record=await source.resolve(cwd,file+'#2',signal);
      assert.equal(record.prompt,'selected');
      const trace=Buffer.from(record.trace).toString();
      assert.match(trace,/result/);
      assert.doesNotMatch(trace,/earlier|private/);
    } finally {
      if (old===undefined) delete process.env[env];
      else process.env[env]=old;
    }
  }
});

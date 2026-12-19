import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSessions,type SessionProvider} from '@wombat/runtime';
import {transcript} from '../src/codex/transcript.js';

test('a restricted consumer cannot upgrade its session to workspace write',async()=>{
  let access:string|undefined;
  const provider:SessionProvider={
    async bind(access) {
      assert.equal(access,'read-only');
      return {binary:'fake',version:'1',isolation:'test'};
    },
    async open(options) { access=options.access; throw new Error('stop before launch'); },
  };
  const requested={access:'workspace-write',home:'home',cwd:'copy',model:'m',settings:{},
    signal:new AbortController().signal,binding:{binary:'fake',version:'1',isolation:'test'}};
  const reader=readSessions(provider);
  await reader.bind('home','copy','m',requested.signal);
  await assert.rejects(reader.open(requested),/stop before launch/);
  assert.equal(access,'read-only');
});

test('native events distinguish a command from a confirmed Skill read',()=>{
  const message={method:'item/completed',params:{item:{id:'a',type:'agentMessage',text:'done'}}};
  const turn={status:'completed' as const,events:[message],usage:{status:'unavailable' as const}};
  assert.equal(transcript(turn,'/copy',false,false).observationComplete,true);
  const command={method:'item/completed',params:{item:{id:'c',type:'commandExecution',cwd:'/copy',
    command:'cat SKILL.md',commandActions:[{type:'read',path:'SKILL.md'}],exitCode:0,status:'completed',aggregatedOutput:'body'}}};
  const withCommand={...turn,events:[command,message]};
  const result=transcript(withCommand,'/copy',false,false);
  assert.equal(result.observationComplete,false);
  assert.equal(result.reads?.[0].itemId,'c');
  assert.equal(result.response,'done');
  assert.throws(()=>transcript(withCommand,'/copy',true,false));
});

import {observedSources,isolationConfig,trialProfile} from '../src/codex/isolated-session.js';
import {sessionTools,mountTools} from '../src/codex/tools.js';
import {digest} from '@wombat/runtime';
import {mkdtempSync,realpathSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

test('native instruction sources are relative, content bound and confined to the session',t=>{
  const cwd=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-sources-')));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const file=path.join(cwd,'AGENTS.md');
  writeFileSync(file,'revision');
  assert.deepEqual(observedSources(cwd,[],[file]),[{path:'AGENTS.md',sha256:digest('revision')}]);
  assert.deepEqual(observedSources(cwd,[],[]),[]);
  assert.throws(()=>observedSources(cwd,[],[path.resolve(cwd,'../AGENTS.md')]),{code:'ISOLATION_UNCONFIRMED'});
});

test('session tools are opt-in, private aliases with content-bound identities',async t=>{
  const dir=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-tools-')));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bin=path.join(dir,'bin');
  mkdirSync(bin);
  const file=path.join(bin,'parser');
  writeFileSync(file,'v1',{mode:0o700});
  const signal=new AbortController().signal;
  const raw=JSON.stringify({parser:file});
  const tools=await sessionTools(signal,raw);
  const mounted=mountTools(dir,tools)!;
  assert.equal(realpathSync(path.join(mounted.dir,'parser')),file);
  const config=isolationConfig(trialProfile,'write',mounted);
  assert.ok(config.includes(JSON.stringify(file)+' = "read"'));
  assert.match(config,/inherit = "none"/);
  assert.match(config,/enabled = false/);
  writeFileSync(file,'v2');
  assert.notDeepEqual(await sessionTools(signal,raw),tools);
  await assert.rejects(sessionTools(signal,'{"parser":"relative"}'));
});

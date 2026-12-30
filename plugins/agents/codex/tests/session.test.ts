import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSessions,type SessionProvider} from '@wombat/runtime';
import {transcript} from '../src/transcript.js';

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

import {observedSources,isolationConfig,trialProfile} from '../src/isolated-session.js';
import {digest} from '@wombat/runtime';
import {mkdtempSync,realpathSync,writeFileSync,rmSync} from 'node:fs';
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

test('Codex maps the supplied tool mount into native read-only grants',()=>{
  const mounted={dir:'/private/trial/tools',read:['/opt/provider/bin/python3']};
  const config=isolationConfig(trialProfile,'write',mounted);
  assert.ok(config.includes(JSON.stringify(mounted.read[0])+' = "read"'));
  assert.match(config,/inherit = "none"/);
  assert.match(config,/enabled = false/);
});

test('a restricted turn separates explicit progress from the unique terminal answer',()=>{
  const answer='{"attemptId":"a","result":{"suggestions":[],"gaps":["No receipt"]}}';
  const item=(id:string,phase:string|null,text:string)=>({method:'item/completed',params:{item:{id,type:'agentMessage',phase,text}}});
  const final=item('answer','final_answer',answer);
  const progress=item('status','commentary','checking evidence');
  const partial=item('draft','partial_answer','{"attemptId":"a","result":{"inspect":"wrong"}}');
  const turn={status:'completed' as const,usage:{status:'observed' as const,total:28},events:[progress,partial,final]};
  const result=transcript(turn,'/copy',true,false);
  assert.equal(result.response,answer);
  assert.equal(result.details?.timeline?.length,3);
  assert.equal(result.usage?.total,28);
  const legacy=item('legacy',null,answer);
  assert.equal(transcript({...turn,events:[legacy]},'/copy',true,false).response,answer);
  const tool={method:'item/completed',params:{item:{id:'tool',type:'commandExecution'}}};
  assert.throws(()=>transcript({...turn,events:[progress,tool,final]},'/copy',true,false),{code:'ROLE_UNEXPECTED_EVENT'});
});

test('ambiguous and intermediate messages never stand in for a final response or erase interruption',()=>{
  const message=(id:string,phase?:string)=>({method:'item/completed',params:{item:{id,type:'agentMessage',phase,text:'{}'}}});
  const first=message('a','final_answer'),second=message('b','final_answer');
  const turn={status:'completed' as const,usage:{status:'observed' as const,total:42},events:[first,second]};
  for(const events of [[message('a','commentary')],[message('a','partial_answer')],[first,second],
    [message('a'),second],[message('a'),message('b')],[message('a','unrecognized')]]){
    const result=transcript({...turn,events},'/copy',true,false);
    assert.equal(result.response,undefined);
    assert.equal(result.reason,'ROLE_INVALID_OUTPUT');
    assert.equal(result.status,'failed');
    assert.equal(result.usage?.total,42);
  }
  const interrupted=transcript({...turn,status:'interrupted',reason:'NATIVE_INTERRUPTED'},'/copy',true,false);
  assert.equal(interrupted.reason,'NATIVE_INTERRUPTED');
  assert.equal(interrupted.status,'interrupted');
});

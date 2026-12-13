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

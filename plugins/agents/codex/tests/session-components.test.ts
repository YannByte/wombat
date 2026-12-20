import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {digest,type SessionEnvironment} from '@wombat/runtime';
import {isolationConfig,trialProfile,adviceProfile} from '../src/isolated-session.js';
import {componentRuns,installComponents,nativeActivity,verifyHooks} from '../src/session-components.js';

const role={path:'sub_agents/checker/AGENT.md',sha256:digest('checker')};
const hook={path:'.codex/hooks.json',source:'/private/test/hooks.json',commands:['sandboxed'],sha256:digest('hook')};
const installed={roles:new Map([['checker',role]]),hook,config:[]};
function rpc(reply:unknown) {
  return {request:async()=>reply,disconnectedWith:new Promise<Error>(()=>{}),close:async()=>{}};
}

test('isolated session installs only frozen roles and wrapped synchronous commands',t=>{
  const home=mkdtempSync(path.join(tmpdir(),'wombat-private-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const environment={home,cwd:'/',tmp:home,permissions:{network:'none',write:'trial-only'},delegated:false} as SessionEnvironment;
  const file=(path:string,text:string)=>({path,text,sha256:digest(text)});
  const native=file('.codex/agents/checker.toml','name="checker"\ndescription="Check"\ndeveloper_instructions="Check the input."');
  const portable=file(role.path,'---\ndescription: Check\n---\nCheck the input.');
  const command=file(hook.path,JSON.stringify({hooks:{PostToolUse:[{hooks:[{type:'command',command:'example'}]}]}}));
  assert.throws(()=>installComponents(environment,[command]),{code:'ISOLATION_UNCONFIRMED'});
  assert.throws(()=>installComponents(environment,[{...native,text:native.text+' '}]),{code:'ISOLATION_UNCONFIRMED'});
  const result=installComponents({...environment,isolateCommand:value=>'sandbox '+value},[native,command]);
  const config=isolationConfig(trialProfile,'write',undefined,result);
  assert.match(config,/fork_turns/);
  assert.match(config,/multi_agent = true/);
  assert.doesNotMatch(isolationConfig(adviceProfile,'read'),/fork_turns|multi_agent = true|hooks = true/);
  assert.throws(()=>isolationConfig(adviceProfile,'read',undefined,result),{code:'ISOLATION_UNCONFIRMED'});
  assert.equal(result.roles.get('checker')?.sha256,native.sha256);
  assert.deepEqual(result.hook?.commands,['sandbox example']);
  assert.match(readFileSync(path.join(home,'roles/checker.toml'),'utf8'),/Check the input/);
  const other=mkdtempSync(path.join(home,'other-'));
  assert.throws(()=>installComponents({...environment,home:other},[native,portable]),{code:'ISOLATION_UNCONFIRMED'});
});

test('native hook trust requires the private source, exact wrapped command and an enabled trusted handler',async()=>{
  const row={sourcePath:hook.source,source:'user',handlerType:'command',async:false,enabled:true,command:'sandboxed',
    key:hook.source+':post_tool_use:0:0',currentHash:'sha256:'+'a'.repeat(64),trustStatus:'trusted'};
  const check=(patch:object)=>verifyHooks(rpc({data:[{hooks:[{...row,...patch}],errors:[]}]}),hook,'/trial','parent');
  await check({});
  for (const patch of [{async:true},{enabled:false},{sourcePath:'/trial/.codex/hooks.json'},{command:'unwrapped'},
      {currentHash:''},{trustStatus:'modified'},{trustStatus:'untrusted'}])
    await assert.rejects(check(patch),{code:'ISOLATION_UNCONFIRMED'});
});

test('a message or wait cannot replace completion of the assigned child in the bound turn',async()=>{
  const scope={threadId:'parent',turnId:'turn'};
  const events:{method:string;params:unknown}[]=[
    {method:'item/completed',params:{...scope,item:{type:'subAgentActivity',kind:'started',agentThreadId:'child'}}},
    {method:'item/completed',params:{...scope,item:{type:'collabAgentToolCall',tool:'wait',senderThreadId:'parent',status:'completed',agentsStates:{}}}},
    {method:'item/completed',params:{threadId:'child',turnId:'other',item:{type:'subAgentActivity',kind:'interacted',agentThreadId:'parent'}}},
  ];
  const runs=(parentThreadId='parent',agentRole='checker')=>componentRuns(
    rpc({thread:{id:'child',parentThreadId,agentRole}}),installed,events,'parent','turn');
  assert.equal(nativeActivity(events,'parent','turn').pending,true);
  assert.deepEqual(await runs(),[]);
  events.push({method:'turn/completed',params:{threadId:'child',turn:{status:'completed'}}});
  assert.equal(nativeActivity(events,'parent','turn').pending,false);
  assert.deepEqual(await runs('unrelated'),[]);
  assert.deepEqual(await runs('parent','worker'),[]);
  assert.deepEqual(await runs(),[{...role,event:'checker',id:'child'}]);
  events.push({method:'turn/completed',params:{threadId:'child',turn:{status:'failed'}}});
  assert.deepEqual(await runs(),[]);
});

test('hook runs require an actual successful native completion for the configured source and turn',async()=>{
  const event={threadId:'parent',turnId:'turn',run:{id:'run',eventName:'postToolUse',source:'user',sourcePath:hook.source,status:'completed'}};
  const results=await componentRuns(rpc({}),installed,[event,{...event,turnId:'other'},{...event,threadId:'child'},
    {...event,run:{...event.run,status:'failed'}},{...event,run:{...event.run,sourcePath:'other'}}]
    .map(params=>({method:'hook/completed',params})),'parent','turn');
  assert.deepEqual(results,[{path:hook.path,sha256:hook.sha256,event:'postToolUse',id:'run'}]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {digest,type SessionTurn} from '@wombat/runtime';
import {compileComponents,dshComponent} from '../src/components.js';
import {componentRuns} from '../src/component-runs.js';

const file=(path:string,text:string)=>({path,text,sha256:digest(text)});
const role=file('sub_agents/checker/AGENT.md','---\ndescription: Check totals\n---\nIndependently verify totals.');
const hook=file('.dsh/hooks.json',JSON.stringify({hooks:{PostToolUse:[
  {matcher:'Bash',hooks:[{type:'command',command:'check'},{type:'command',command:'verify'}]},
]}}));
const components=compileComponents([hook,role]);
const signal=new AbortController().signal;
const bash={event:'PostToolUse',session:'parent',id:'a',tool:'bash',input:{command:"echo 'test'"},response:[]};
const delegate={event:'subagent',session:'parent',id:'b',tool:'delegate_checker',child:'child'};
const turn:SessionTurn={threadId:'parent',status:'completed',traceComplete:true,commands:[],
  details:{commands:[],timeline:[bash,delegate].map(({id,tool})=>({type:'tool/result',callId:id,tool,failed:false}))}};

test('DSH accepts only frozen roles and synchronous command declarations',()=>{
  for (const name of ['.dsh/plugins/index.js','.dsh/cordis.patch.yml','.codex/hooks.json','sub_agents/../AGENT.md'])
    assert.equal(dshComponent(name),undefined);
  for (const replacement of ['PreToolUse','Unknown']) assert.equal(dshComponent(hook.path)!.validate!(hook.text.replace('PostToolUse',replacement)),false);
  for (const text of ['{}',hook.text.replace('Bash','.*'),hook.text.replace('"type":','"async":true,"type":'),
    hook.text.replace('"type":','"timeout":61,"type":'),hook.text.replace('"check"','" "'),hook.text.replace('"hooks":','"hooks":{},"hooks":')])
    assert.throws(()=>compileComponents([file(hook.path,text)]),{code:'CAPABILITY_UNAVAILABLE'});
  for (const prefix of ['name: other','model: override','tools: [bash]'])
    assert.equal(dshComponent(role.path)!.validate!(role.text.replace('description:',prefix+'\ndescription:')),false);
  assert.throws(()=>compileComponents([role,role]),{code:'CHANGE_CONFLICT'});
  assert.throws(()=>compileComponents([{...hook,text:hook.text+' '}]),{code:'CHANGE_CONFLICT'});
});

test('DSH binds successful callbacks to the parent, tool call and frozen bytes',async()=>{
  const commands:string[]=[];
  const runs=componentRuns(components,'/work',async(cwd,command,_,output,input)=>{
    assert.equal(cwd,'/work');
    assert.deepEqual(JSON.parse(Buffer.from(input!).toString()).tool_input,bash.input);
    commands.push(command);
    output('stdout',Buffer.from(JSON.stringify({hookSpecificOutput:{additionalContext:command}})));
    return 0;
  });
  assert.deepEqual(runs.confirmed(turn),[]);
  assert.equal(await runs.handle(bash,signal),'check\nverify');
  assert.deepEqual(commands,['check','verify']);
  await runs.handle(delegate,signal);
  await runs.handle({...delegate,session:'other'},signal);
  await runs.handle({...delegate,id:'unknown'},signal);
  assert.deepEqual(runs.confirmed(turn),[
    {path:hook.path,sha256:hook.sha256,id:'a',event:bash.event},
    {path:role.path,sha256:role.sha256,id:'child',event:delegate.event},
  ]);
  for (const change of [{threadId:'unrelated'},{traceComplete:false},{status:'aborted' as const},
    {details:{commands:[],timeline:[{type:'tool/result',callId:'b',tool:delegate.tool,failed:true}]}}])
    assert.deepEqual(runs.confirmed({...turn,...change}),[]);
});

test('DSH ignores a generic delegation and gives no credit for a partial hook group',async()=>{
  const runs=componentRuns(components,'/work',async(_,command)=>command==='check'?0:1);
  for (const item of [bash,{...bash,tool:'read'},{...delegate,tool:'subagent'},{...delegate,child:'parent'}])
    await assert.rejects(runs.handle(item,signal));
  assert.deepEqual(runs.confirmed(turn),[]);
});

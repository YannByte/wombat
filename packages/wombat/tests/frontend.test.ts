import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Writable} from 'node:stream';
import {cliPlugin,type Operations} from '@wombat/interface-cli';
import {CoreError} from '@wombat/runtime/contracts';
import {operations,start} from '../src/composition/frontend.js';

function capture(){
  const controller=new AbortController();
  let out='',err='';
  const stream=(write:(value:string)=>void)=>new Writable({write(chunk,_encoding,done){write(String(chunk));done();}}) as NodeJS.WriteStream;
  return {controller,out:()=>out,err:()=>err,terminal:{stdin:process.stdin,signal:controller.signal,
    stdout:stream(value=>out+=value),stderr:stream(value=>err+=value)}};
}

test('the host can replace its frontend and disposes the interrupted component once',async()=>{
  const io=capture();
  const calls:string[]=[];
  const ports:Operations={...operations,async maintenance(request){
    calls.push(request.action);
    return {action:'doctor',facts:{installation:'managed',runtime:'26',version:'1.2.3',path:'pathReady'}};
  }};
  await assert.rejects(start(undefined,[],io.terminal,ports),{code:'CAPABILITY_UNAVAILABLE'});
  assert.equal(await start(cliPlugin,['system','doctor','--help'],capture().terminal,ports),0);
  assert.equal(await start(cliPlugin,['system','update','--base-url','file:///'],capture().terminal,ports),1);
  assert.deepEqual(calls,[]);
  assert.equal(await start(cliPlugin,['system','doctor','--json'],io.terminal,ports),0);
  const cli=JSON.parse(io.out());
  assert.equal(io.err(),'');
  let released=0;
  const result=await start({name:'test.interface',revision:1,apply(ctx){
    ctx.effect(()=>()=>{released++;});
    ctx.provide('frontend',async(_args,session)=>{
      const reply=await session.operations.maintenance({action:'doctor'},session.signal);
      assert.ok(reply.action==='doctor');
      assert.equal(reply.facts.version,cli.version);
      assert.equal(reply.facts.installation,'managed');
      assert.equal(cli.checks[0].status,'pass');
      io.controller.abort();
      return session.signal.aborted?130:0;
    });
  }},[],io.terminal,ports);
  assert.equal(result,130);
  assert.equal(released,1);
  assert.deepEqual(calls,['doctor','doctor']);
});

test('an absent update provider leaves local checks and help available',async()=>{
  const requests:string[]=[];
  const ports:Operations={...operations,async maintenance(request){
    requests.push(request.action);
    if(request.action!=='doctor')throw new CoreError('CAPABILITY_UNAVAILABLE','maintenance');
    return {action:'doctor',facts:{installation:'source',runtime:'26',version:'1.2.3',path:'pathMissing'}};
  }};
  const io=capture();
  assert.equal(await start(cliPlugin,['system','update','--check','--json'],io.terminal,ports),1);
  assert.equal(JSON.parse(io.out()).error.code,'CAPABILITY_UNAVAILABLE');
  assert.equal(await start(cliPlugin,['system','doctor'],capture().terminal,ports),2);
  assert.equal(await start(cliPlugin,['improve','--help'],capture().terminal,ports),0);
  assert.deepEqual(requests,['check','doctor']);
});

test('read-only task references survive frontend replacement without maintenance or execution',async()=>{
  const unavailable=async():Promise<never>=>{throw new CoreError('CAPABILITY_UNAVAILABLE','unavailable');};
  const ports:Operations={...operations,maintenance:unavailable,
    async request(input){
      assert.deepEqual(input,{action:'task_list',project:process.cwd()});
      return {kind:'tasks',project:process.cwd(),tasks:[{taskId:'example',title:'Task',recordedAt:'2026-12-01'}]};
    }};
  const io=capture();
  assert.equal(await start(cliPlugin,['task','list','--project',process.cwd(),'--json','--no-input','--fields','taskId,title,recordedAt'],io.terminal,ports),0);
  const {data}=JSON.parse(io.out());
  assert.equal(data[0].taskId,'example');
  const alternate=await start({name:'test.reader',revision:1,apply(ctx){
    ctx.provide('frontend',async(_args,session)=>{
      const reply=await session.operations.request({action:'task_list',project:process.cwd()},{signal:session.signal});
      assert.ok(reply.kind==='tasks');
      assert.deepEqual(reply.tasks,data);
      return 0;
    });
  }},[],capture().terminal,ports);
  assert.equal(alternate,0);
});

test('empty arguments show help in interactive and non-interactive sessions',async()=>{
  for(const [agent,tty,args] of [[false,true,[]],[true,true,[]],[false,true,['--help']],[false,false,[]],[false,true,['--json']]] as const){
    const io=capture();
    const input=Object.assign(Object.create(process.stdin),{});
    Object.defineProperty(input,'isTTY',{value:tty});
    io.terminal.stdin=input;
    Object.assign(io.terminal.stdout,{isTTY:tty});
    const ports:Operations={...operations,currentAgent:()=>agent?'codex':undefined};
    assert.equal(await start(cliPlugin,[...args],io.terminal,ports),0);
    assert.match(io.out(),/wombat/);
  }
});

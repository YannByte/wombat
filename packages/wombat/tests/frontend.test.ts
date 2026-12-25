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
  assert.equal(await start(cliPlugin,['diagnose','--help'],capture().terminal,ports),0);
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

test('interactive diagnosis propagates cancellation and never falls through to another operation',async t=>{
  const {PassThrough}=await import('node:stream');
  const {setTimeout:pause}=await import('node:timers/promises');
  const io=capture();
  const stream=new PassThrough();
  Object.assign(stream,{isTTY:true,setRawMode(){},ref(){},unref(){}});
  Object.assign(io.terminal,{stdin:stream});
  Object.assign(io.terminal.stdout,{isTTY:true,columns:84,rows:24});
  let cancelled=0;
  const actions:string[]=[];
  const ports:Operations={...operations,currentAgent:()=>undefined,home:cwd=>({project:cwd}),
    async request(input,query){
      actions.push(input.action);
      if(input.action!=='diagnose'||input.history!=='7d'||input.model||!query.completedOnly||!query.signal)
        throw new Error('Unexpected action');
      const signal=query.signal;
      query.progress?.('diagnosis.history');
      return new Promise((_,reject)=>signal.addEventListener('abort',()=>{
        cancelled++;
        reject(signal.reason);
      },{once:true}));
    }};
  const running=start(cliPlugin,['--lang','en'],io.terminal,ports);
  t.after(async()=>{io.controller.abort();await running;stream.destroy();});
  async function until(ready:()=>boolean){
    const end=Date.now()+8000;
    while(!ready()&&Date.now()<end)await pause(15);
    assert.ok(ready(),io.out().slice(-500)+io.err());
  }
  await until(()=>io.out().includes('Files only'));
  assert.deepEqual(actions,[]);
  for(const stop of ['\x1b','\x03']){
    const start=io.out().length;
    stream.write('1');
    await until(()=>io.out().slice(start).includes('Reading tasks in scope'));
    stream.write('y');
    stream.write(stop);
    await until(()=>io.out().slice(start).includes('Files only'));
  }
  assert.equal(cancelled,2);
  assert.deepEqual(actions,['diagnose','diagnose']);
  stream.write('q');
  assert.equal(await running,0);
});

test('a recognized Agent, direct command, or non-interactive stream bypasses the home menu',async()=>{
  for(const [agent,tty,args] of [[true,true,[]],[false,true,['--help']],[false,false,[]],[false,true,['--json']]] as const){
    const io=capture();
    const input=Object.assign(Object.create(process.stdin),{});
    Object.defineProperty(input,'isTTY',{value:tty});
    io.terminal.stdin=input;
    Object.assign(io.terminal.stdout,{isTTY:tty});
    let home=false;
    const ports:Operations={...operations,currentAgent:()=>agent?'codex':undefined,home(){home=true;return undefined;}};
    assert.equal(await start(cliPlugin,[...args],io.terminal,ports),0);
    assert.match(io.out(),/wombat/);
    assert.equal(home,false);
  }
});

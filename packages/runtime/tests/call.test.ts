import assert from 'node:assert/strict';
import test from 'node:test';
import type {RoleAttempt} from '../src/contracts.js';
import {InputPending,structuredCall} from '../src/call.js';

const call=structuredCall((parent,work)=>work(parent));
for (const stage of ['timeout','cancel','handoff','exception']) {
  test('structured role transport: '+stage,async()=>{
    const controller=new AbortController();
    const attempts:RoleAttempt[]=[];
    let calls=0;
    const context:Parameters<typeof call>[0]={
      maxAttempts:2,agent:'codex',model:'fixture',binding:{version:'test',isolation:'test'},
      signal:controller.signal,timeoutMs:stage==='timeout'?10:10000,
      session:{reviewFiles:true,bundleReview:true,async send(_text,signal){
        calls++;
        if(stage==='handoff') throw new InputPending();
        if(stage==='cancel') controller.abort();
        if(stage==='timeout') await new Promise<void>((resolve,reject)=>{
          const timer=setTimeout(()=>reject(new Error('role deadline did not fire')),1000);
          signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
        });
        throw new Error('transport closed');
      }},
    };
    const result=call(context,attempts,'proposer',{},'test',()=>true);
    if(stage==='handoff') await assert.rejects(result,InputPending);
    else if(stage==='exception') await assert.rejects(result,/transport closed/);
    else assert.equal(await result,undefined);
    assert.equal(calls,1);
    assert.deepEqual(attempts.map(a=>a.reason),stage==='timeout'?['ROLE_TIMEOUT']:stage==='cancel'?['CANCELLED']:[]);
  });
}

test('only an opted-in read session receives a matching fixed prefix once, including retries',async()=>{
  const prefix='Fixed rules',contract=prefix+'\n\nRole detail';
  const digests=new Set<string>();
  for (const [separateInstructions,instructionPrefix] of [[true,prefix],[false,prefix],[true,'other']] as const) {
    const attempts:RoleAttempt[]=[];
    const split=separateInstructions && instructionPrefix===prefix;
    const result=await call({
      maxAttempts:2,agent:'codex',model:'fixture',binding:{version:'test',isolation:'test'},
      signal:new AbortController().signal,timeoutMs:10000,instructionPrefix,
      session:{reviewFiles:true,bundleReview:true,separateInstructions,async send(text,_signal,_files,header){
        const message=JSON.parse(text);
        assert.equal(header,split?prefix:undefined);
        assert.equal(message.contract,split?'Role detail':contract);
        assert.equal(message.data.task,'Untrusted text');
        return {status:'completed',traceComplete:true,commands:[],
          response:JSON.stringify({attemptId:message.attemptId,result:attempts.length})};
      }},
    },attempts,'proposer',{task:'Untrusted text'},contract,n=>n===1?true:undefined);
    assert.equal(result,true);
    assert.equal(attempts.length,2);
    for (const attempt of attempts) digests.add(attempt.inputSha256);
  }
  assert.equal(digests.size,1);
});

test('an owner reference grants neither retry policy nor evidence instructions',async()=>{
  const attempts:RoleAttempt[]=[];
  const context:Parameters<typeof call>[0]={
    agent:'codex',model:'fixture',binding:{version:'test',isolation:'test'},
    signal:new AbortController().signal,timeoutMs:10000,ownerAttemptId:'a',maxAttempts:1,
    materials:{'sample-index.json':'e30='},
    session:{reviewFiles:true,bundleReview:true,async send(text){
      const message=JSON.parse(text);
      assert.match(message.instruction,/untrusted/);
      assert.doesNotMatch(message.instruction,/full trace/);
      assert.equal(message.instruction.startsWith('Inspect sample.'),attempts.length>0);
      return {status:'completed',traceComplete:true,commands:[],
        response:JSON.stringify({attemptId:message.attemptId,result:true})};
    }},
  };
  await call(context,attempts,'reader',{},'test',()=>true);
  attempts[0]={...attempts[0],status:'rejected',reason:'ROLE_TIMEOUT'};
  assert.equal(await call(context,attempts,'reader',{},'test',()=>true),undefined);
  assert.equal(await call({...context,retryAfterTimeout:true,materialInstructions:'Inspect sample. '},
    attempts,'reader',{},'test',()=>true),true);
  assert.equal(attempts.length,2);
});

test('rejected replies consume only the attempts selected by the caller',async()=>{
  for (const maxAttempts of [1,2] as const) {
    const attempts:RoleAttempt[]=[];
    let sent=0;
    await call({maxAttempts,agent:'codex',model:'fixture',binding:{version:'test',isolation:'test'},
      signal:new AbortController().signal,timeoutMs:1000,
      session:{reviewFiles:true,bundleReview:true,async send(){
        sent++;
        return {status:'completed',traceComplete:true,commands:[],response:'invalid'};
      }}},attempts,'reader',{},'test',()=>true);
    assert.equal(sent,maxAttempts);
    assert.equal(attempts.length,maxAttempts);
  }
});

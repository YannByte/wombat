import assert from 'node:assert/strict';
import test from 'node:test';
import type {RoleAttempt} from '@wombat/protocol/shared';
import {InputPending,structuredCall,type CallContext} from '../src/call.js';

const call=structuredCall((parent,work)=>work(parent));
for (const stage of ['timeout','cancel','handoff','exception']) {
  test('structured role transport: '+stage,async()=>{
    const controller=new AbortController();
    const attempts:RoleAttempt[]=[];
    let calls=0;
    const context:CallContext={
      agent:'codex',model:'fixture',binding:{version:'test',isolation:'test'},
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

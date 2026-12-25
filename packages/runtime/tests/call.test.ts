import {readTurn} from '../src/session.js';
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

test('structured follow-ups stay in one thread, verify identity and never restart an unsupported session',async()=>{
  for(const mode of ['valid','wrong-id','unsupported']){
    let opens=0,sends=0,closes=0,reserved=0,reads=0;
    const attempts:RoleAttempt[]=[];
    const session=readTurn(work=>work('home','work'),{async open(){
      opens++;
      return {cumulativeTurns:mode!=='unsupported',async close(){closes++;},async cancel(){},async *events(){},
        async send({text}){
          sends++;
          const request=JSON.parse(text);
          if(sends===2)assert.deepEqual(request.data,{evidence:'step'});
          const response=JSON.stringify({attemptId:mode==='wrong-id'?'wrong':request.attemptId,
            result:sends===1?{inspect:'step'}:{done:true}});
          return {status:'completed' as const,response,traceComplete:true,commands:[],usage:{status:'observed' as const,total:sends*10}};
        }};
    }},{binary:'test',isolation:'test',version:'test'},{model:'fixture'});
    const result=await call({model:'fixture',agent:'codex',maxAttempts:1,binding:{isolation:'test',version:'test'},
      timeoutMs:10000,signal:new AbortController().signal,session,reserveSession(){reserved++;},
      continuation(value){
        if(value&&typeof value==='object'&&'inspect' in value){reads++;return {evidence:value.inspect};}
      }},attempts,'review',{},'review evidence',value=>value);
    assert.deepEqual([opens,closes,reserved,attempts.length],[1,1,1,1]);
    assert.equal(sends,mode==='valid'?2:1);
    assert.equal(reads,mode==='wrong-id'?0:1);
    assert.equal(attempts[0].usage?.total,sends*10);
    assert.deepEqual(result,mode==='valid'?{done:true}:undefined);
    assert.equal(attempts[0].reason,mode==='valid'?undefined:mode==='wrong-id'?'ROLE_INVALID_OUTPUT':'CAPABILITY_UNAVAILABLE');
  }
});

test('the same envelope decoder handles intermediate and final BOMs without relaxing identity checks',async()=>{
  for(const [mode,expected] of [['bom',undefined],['wrong','ATTEMPT_ID_MISMATCH'],['bad','INVALID_JSON'],
    ['extra','INVALID_ENVELOPE'],['native','SESSION_INVALID_OUTPUT'],['missing','EMPTY_RESPONSE'],['large','RESPONSE_LIMIT'],['multiple','INVALID_JSON']] as const){
    const attempts:RoleAttempt[]=[],failures:string[]=[];
    let turns=0,reads=0,validated=0;
    const session=readTurn(work=>work('home','work'),{async open(){
      return {cumulativeTurns:true,async close(){},async cancel(){},async *events(){},
        async send({text}){
          const {attemptId}=JSON.parse(text);
          const result=++turns===1?{inspect:'step'}:{done:true};
          const reply=JSON.stringify({attemptId:turns===2&&mode==='wrong'?'wrong':attemptId,result,
            ...(turns===2&&mode==='extra'?{other:1}:{})});
          if(turns===2&&mode==='native')
            return {status:'failed' as const,reason:'ROLE_INVALID_OUTPUT',traceComplete:false,commands:[],usage:{status:'observed' as const,total:20}};
          const response=mode==='bom'?'\uFEFF'+reply:turns===1?reply:
            mode==='bad'?'{':mode==='large'?'中'.repeat(22000):mode==='missing'?'':mode==='multiple'?reply+reply:reply;
          return {status:'completed' as const,traceComplete:true,commands:[],response,usage:{status:'observed' as const,total:turns*10}};
        }};
    }},{binary:'test',isolation:'test',version:'test'},{model:'fixture'});
    const output=await call({model:'fixture',agent:'codex',maxAttempts:1,binding:{isolation:'test',version:'test'},
      timeoutMs:10000,signal:new AbortController().signal,session,invalidOutput:reason=>failures.push(reason),
      continuation(value){
        if(value&&typeof value==='object'&&'inspect' in value){reads++;return {evidence:'test'};}
      }},attempts,'diagnoser',{},'test',value=>{validated++;return value;});
    assert.equal(turns,2,mode);
    assert.equal(reads,1);
    assert.equal(attempts.length,1);
    assert.equal(attempts[0].usage?.total,20);
    assert.equal(attempts[0].reason,expected?'ROLE_INVALID_OUTPUT':undefined);
    assert.equal(validated,expected?0:1);
    assert.deepEqual(failures,expected?[expected]:[]);
    assert.deepEqual(output,expected?undefined:{done:true});
  }
});

test('duplicate JSON keys cannot authorize a read or overwrite a final result',async()=>{
  for(const [extra,body,valid=false] of [
    ['"attemptId":"wrong",','{"inspect":"x"}'],
    ['"\\u0061ttemptId":"wrong",','{"inspect":"x"}'],
    ['"result":false,','{"inspect":"x"}'],
    ['','{"inspect":"x","inspect":"x"}'],
    ['','{"items":[{"a":1,"\\u0061":2}]}'],
    ['','{"items":[{"a":1},{"a":2}],"note":"\\"a\\":{}"}',true]
  ] as const){
    const attempts:RoleAttempt[]=[],failures:string[]=[];
    let reads=0,validated=0,sends=0;
    const output=await call({model:'fixture',agent:'codex',maxAttempts:1,binding:{isolation:'test',version:'test'},
      timeoutMs:1000,signal:new AbortController().signal,invalidOutput:reason=>failures.push(reason),
      session:{reviewFiles:false,bundleReview:false,async send(text,_signal,_files,_prefix,next){
        sends++;
        const response='{'+extra+'"attemptId":"'+JSON.parse(text).attemptId+'","result":'+body+'}';
        const turn={status:'completed' as const,response,traceComplete:true,commands:[]};
        next?.(turn);
        return turn;
      }},continuation(value){
        if(value&&typeof value==='object'&&'inspect' in value){reads++;return {evidence:'test'};}
      }
    },attempts,'diagnoser',{},'test',value=>{validated++;return value;});
    assert.equal(sends,1);
    assert.deepEqual(failures,valid?[]:['DUPLICATE_JSON_KEY'],extra+body);
    assert.equal(reads,0);
    assert.equal(validated,valid?1:0);
    assert.deepEqual(output,valid?JSON.parse(body):undefined);
    assert.equal(attempts[0].status,valid?'accepted':'rejected');
  }
});

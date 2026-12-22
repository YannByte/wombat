import test from 'node:test';
import assert from 'node:assert/strict';
import {respond,type NativeHost} from '../src/request.js';

test('Native uses an explicit route, validates bounded input and checks separate authorization before dispatch',async()=>{
  let calls=0;
  const host:NativeHost={version:'test',failure:()=>'STALE',operations:new Map([
    ['change apply',{inputs:[{properties:{revision:{}},required:['revision']}],authorization:'change.apply',
      async call({revision}){calls++;if(revision==='old')throw new Error('secret');return {revision};}}]
  ])};
  const run=async(args:string,body='')=>{
    const input=(async function*(){yield Buffer.from(body);})();
    return JSON.parse((await respond(args.split(' '),input,host)).json);
  };
  assert.equal((await run('capabilities')).protocol,1);
  assert.equal((await run('change apply --help')).data.oneOf[0].properties.authorize.const,'change.apply');
  assert.equal((await run('change_apply')).error.code,'CAPABILITY_UNAVAILABLE');
  for(const body of ['[]','null','{','{"authorize":"change.apply","action":"change_apply","revision":"r"}'])
    assert.equal((await run('change apply --stdin',body)).error.code,'INVALID_ARGUMENT');
  assert.equal((await run('change apply --stdin',' '.repeat(1024*1024+1))).error.code,'INPUT_LIMIT');
  assert.equal((await run('change apply --stdin','{"authorize":"change.undo"}')).error.code,'AUTHORIZATION_REQUIRED');
  assert.equal(calls,0);
  const submit=(revision:string)=>run('change apply --stdin',JSON.stringify({revision,authorize:'change.apply'}));
  assert.deepEqual((await submit('new')).data,{revision:'new'});
  const failure=await submit('old');
  assert.equal(failure.error.code,'STALE');
  assert(!JSON.stringify(failure).includes('secret'));
  assert.equal(calls,2);
});

test('a missing role contract blocks continuation without retry or fallback',async()=>{
  let calls=0;
  const host:NativeHost={version:'test',failure:()=>'UNAVAILABLE',operations:new Map([
    ['review prepare',{inputs:[{properties:{},required:[]}],async call(){calls++;return {handoff:{role:'review'}};}}]
  ])};
  const result=await respond(['review','prepare'],(async function*(){})(),host);
  assert.equal(JSON.parse(result.json).error.code,'INCOMPLETE_HANDOFF');
  assert.equal(calls,1);
});

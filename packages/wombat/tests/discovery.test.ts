import test from 'node:test';
import assert from 'node:assert/strict';
import {CoreError} from '@wombat/runtime/contracts';
import type {Probe} from '@wombat/runtime';
import type {AgentCapabilities} from '@wombat/workspace';
import {listAgents} from '../src/composition/discovery.js';

const probe:Probe=work=>work('/home','/workspace');
const signal=new AbortController().signal;
const agent:AgentCapabilities={
  id:'dsh',static:{} as AgentCapabilities['static'],version:async()=>'1',
  models:async()=>assert.fail('Login discovery must not enumerate models.'),
};

test('installation and login are independent and optional',async()=>{
  const {agents}=await listAgents([
    {...agent,login:async()=>'signed_out'},
    {...agent,login:async()=>{throw new CoreError('ISOLATION_UNCONFIRMED','private');}},
    agent,
    {...agent,version:async()=>{throw new CoreError('AGENT_UNAVAILABLE','missing');},login:async()=>'signed_in'},
  ],probe,signal);
  assert.deepEqual(agents.map(x=>[x.availability,x.login,x.gap]),[
    ['available','signed_out',undefined],
    ['available','unknown','ISOLATION_UNCONFIRMED'],
    ['available',undefined,undefined],
    ['unavailable',undefined,'AGENT_UNAVAILABLE'],
  ]);
  assert.ok(!JSON.stringify(agents).includes('private'));
});

test('cancellation during sign-in discovery cancels the request',async()=>{
  const controller=new AbortController();
  await assert.rejects(listAgents([{...agent,login:async()=>{
    controller.abort();
    throw new Error();
  }}],probe,controller.signal),{code:'CANCELLED'});
});

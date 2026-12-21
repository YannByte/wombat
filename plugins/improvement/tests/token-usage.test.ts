import assert from 'node:assert/strict';
import test from 'node:test';
import {tokenUsage} from '../src/services/token-usage.js';

test('weight cache hits by input and keep retries separate from host submissions',()=>{
  const a={role:'proposer',usage:{status:'observed' as const,input:10,cached:8,output:3}};
  const b={role:'executor',usage:{status:'observed' as const,input:80,cached:4,output:2}};
  const result=tokenUsage(3,[a,b,a,{role:'composer',source:'current'}]);
  assert.deepEqual(result.total,{sessions:3,observed:3,input:100,cached:20,uncached:80,output:8,cacheHitRate:.2});
  assert.equal(result.currentSessionCalls,1);
  assert.equal(result.roles.find(r=>r.role==='proposer')?.sessions,2);
});

test('missing, inconsistent and unfinished counters do not establish cache savings',()=>{
  const count=(input:number,cached?:number)=>({role:'executor',usage:{status:'observed' as const,input,cached}});
  assert.equal(tokenUsage(1,[count(0,0)]).total.cacheHitRate,undefined);
  assert.equal(tokenUsage(1,[count(9,0)]).total.cacheHitRate,0);
  assert.equal(tokenUsage(2,[count(9,9),count(1,2)]).total.cached,undefined);
  assert.deepEqual(tokenUsage(2,[count(9),count(10,4)]).total,{sessions:2,observed:2,input:19});
  assert.deepEqual(tokenUsage(2,[count(9),{role:'proposer'}]).total,{sessions:2,observed:1});
  const pending=tokenUsage(2,[count(9,1)]);
  assert.equal(pending.unattributedSessions,1);
  assert.equal(pending.total.uncached,undefined);
});

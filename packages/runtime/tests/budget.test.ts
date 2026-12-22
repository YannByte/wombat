import assert from 'node:assert/strict';
import test from 'node:test';
import {allocate,available,settle} from '@wombat/runtime';

test('parallel children reserve before work and settle cumulative spend exactly once',()=>{
  const budget={maxSessions:6,sessions:1};
  const children=Array.from({length:2},()=>({allocated:0,spent:0,closed:false}));
  const [a,b]=children;
  assert.equal(allocate(budget,children,a,3),3);
  assert.equal(allocate(budget,children,b,3),2);
  assert.equal(available(budget,children),0);
  assert.throws(()=>allocate(budget,children,b,1));
  assert.equal(settle(budget,a,1,false),1);
  assert.equal(settle(budget,a,1,false),0);
  assert.equal(available(budget,children),0);
  assert.equal(settle(budget,a,1,true),0);
  assert.equal(allocate(budget,children,b,3),2);
  assert.equal(settle(budget,b,4,true),4);
  assert.equal(settle(budget,b,4,true),0);
  assert.equal(budget.sessions,6);
  assert.throws(()=>settle(budget,b,3,true));
  assert.throws(()=>settle(budget,a,2,true));
  assert.throws(()=>allocate(budget,children,b,1));
});

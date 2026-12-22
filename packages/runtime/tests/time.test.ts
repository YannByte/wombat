import assert from 'node:assert/strict';
import test from 'node:test';
import {elapsed,interruptedElapsed,renew,startSegment,stepWindow} from '@wombat/runtime';

test('time is charged once per active segment and bounded on loss of ownership',()=>{
  const minute=60_000;
  const part=startSegment(0,30*minute,1000,0);
  for(let i=1;i<=24;i++) assert.ok(renew(part,1000+i*10_000,i*10_000));
  assert.equal(elapsed(part,4*minute),4*minute);
  const resumed=startSegment(part.lastElapsed,30*minute,86_400_000,12);
  assert.equal(resumed.timeoutMs-elapsed(resumed,12),26*minute);
  assert.equal(interruptedElapsed(resumed,99_000_000),4*minute+15_000);
  assert.equal(renew(resumed,resumed.expires),false);
  assert.equal(interruptedElapsed(startSegment(10,20,100,0),1000),20);
});

test('a step allows cleanup and only yields after dispatch in this window',()=>{
  let time=0;
  const step=stepWindow(2000,()=>time);
  assert.equal(step.admit(1500),undefined);
  time=300;
  assert.equal(step.admit(1500),'STEP_BUDGET');
  assert.equal(step.admit(1),'STEP_BUDGET');
  const next=stepWindow(2000,()=>time);
  assert.equal(next.admit(2000),'STEP_BUDGET_TOO_SMALL');
});

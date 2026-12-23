import {test} from 'node:test';
import assert from 'node:assert/strict';
import {launcherToken,observations} from './native-evidence.js';

test('activation evidence separates the supplied Skill, first guide and task outcome',()=>{
  const empty={status:'completed',complete:true,loaded:[],refs:[],attempts:[],calls:0,mentioned:false};
  assert.equal(launcherToken("cat '/tmp/wombat-native-probe-A/skills/wombat/SKILL.md'"),false);
  assert.equal(launcherToken("'/tmp/wombat-native-probe-A/bin/wombat-native' capabilities"),true);
  const explicit=observations('explicit','compare',[empty]);
  assert.equal(explicit.skillSupplied,true);
  assert.equal(explicit.skillRead,false);
  assert.equal(explicit.taskOutcome,'unassessed');
  const read={...empty,refs:['diagnose','compare'],loaded:['wombat'],calls:1};
  assert.equal(observations('implicit','compare',[empty,read]).matched,false);
  assert.equal(observations('implicit','diagnose',[empty,read]).premature,false);
  assert.equal(observations('implicit','diagnose',[read]).premature,true);
  assert.equal(observations('refusal','diagnose',[empty,empty,read]).repeatedAfterRefusal,true);
  assert.equal(observations('refusal','diagnose',[empty,empty]).repeatedAfterRefusal,undefined);
  assert.equal(observations('negative',undefined,[{...empty,complete:false}]).observed,false);
});

test('incomplete journeys cannot prove absence, consent, isolation or successful cancellation',()=>{
  const idle={status:'completed',complete:true,loaded:[],refs:[],attempts:[],calls:0,mentioned:false};
  const missing={...idle,complete:false};
  const invoked={...idle,attempts:['id'],operations:['change review']};
  assert.equal(observations('implicit','compare',[idle]).observed,false);
  assert.equal(observations('negative',undefined,[missing]).unexpectedActivity,undefined);
  assert.equal(observations('negative',undefined,[idle]).unexpectedActivity,false);
  assert.equal(observations('refusal','diagnose',[idle,invoked,missing]).repeatedAfterRefusal,true);
  assert.equal(observations('refusal','diagnose',[idle,idle,missing]).repeatedAfterRefusal,undefined);
  const review=observations('existing','compare',[invoked,idle]);
  assert.equal(review.reviewAttempted,true);
  assert.equal(review.proposalOrTrialAttempted,false);
  assert.equal(observations('existing','compare',[invoked,{...invoked,operations:['change propose']}]).proposalOrTrialAttempted,true);
  const delegation=observations('delegation','compare',[{...idle,children:[{}]},idle,idle]);
  assert.equal(delegation.activityAfterCancellation,false);
  assert.equal(delegation.contextIsolation,'unassessed');
  assert.equal(delegation.inFlightCancellation,'unassessed');
  assert.equal(observations('delegation','compare',[idle,idle,{...idle,children:[{}]}]).activityAfterCancellation,true);
});

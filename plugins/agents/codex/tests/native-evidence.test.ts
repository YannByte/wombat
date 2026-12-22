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

import assert from 'node:assert/strict';
import test from 'node:test';
import {standard} from '../src/standard.js';

test('a Probe requests execution without grading, a comparison pairs both sides',()=>{
  const input={mode:'compare' as const,reuseBaseline:false,probe:false,content:true,blind:true};
  assert.deepEqual(standard.task(input),{variants:['baseline','candidate'],content:true,blind:true,
    reviewPolicy:{discovery:true,followup:true,conflict:true}});
  const probe=standard.task({...input,reuseBaseline:true,probe:true});
  assert.deepEqual(probe.variants,['candidate']);
  assert.ok(!probe.content && !probe.blind);
});

test('freeze one axis of variation and respect Case overrides',()=>{
  assert.deepEqual(standard.suite({mode:'model_upgrade',baselineModel:'A',candidateModel:'B',change:false}),
    {models:['A','B'],pairing:'model',reduction:'mean'});
  assert.equal(standard.case({mode:'regression',caseType:'skill_trigger'}).metric,'activation');
  assert.equal(standard.suite({mode:'regression',change:true,model:'A'}).pairing,'harness');
  assert.deepEqual(standard.case({caseType:'task',mode:'harness_pruning',repetitions:3,threshold:0.3}),
    {metric:'task_pass',purpose:'preserve',repetitions:3,threshold:0.3});
});

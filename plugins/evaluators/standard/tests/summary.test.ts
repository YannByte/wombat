import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizePairs} from '../src/summary.js';
import type {Sample} from '@wombat/evaluation';

const first:Sample={caseId:'a',revision:'r',purpose:'improve',repetition:1,repetitions:1,
  threshold:0,metric:'task_pass',before:0,after:1};
test('equal case weights, separate measures, real zeroes and known failures despite gaps',()=>{
  const repeated=[1,2,3].map(repetition=>({...first,caseId:'b',repetitions:3,repetition,before:1,after:0}));
  const result=summarizePairs([first,...repeated,
    {...first,caseId:'c',repetitions:3,gap:'REVIEW_LOST',failure:true,regression:true},
    {...first,caseId:'d',purpose:'observe'},
    {...first,caseId:'e',metric:'activation',before:0.75,threshold:0.3},
    {...first,caseId:'f',incomparable:true}]);
  assert.equal(result.totals.length,3);
  assert.equal(result.totals[0].delta,0);
  assert.equal(result.totals[0].valid,4);
  assert.equal(result.totals[0].planned,8);
  assert.deepEqual(result.totals[0].counts,{improved:1,regressed:1,unchanged:0,incomparable:1,unconfirmed:1});
  assert.equal(result.cases[1].minimum,0);
  assert.equal(result.cases[2].gaps.length,3);
  assert.equal(result.cases[2].delta,undefined);
  assert.deepEqual(result.cases[2].failures,[1]);
  assert.deepEqual(result.cases[2].regressions,[1]);
  assert.equal(result.cases[4].outcome,'unchanged');
});
test('a repeated attempt cannot add another sample or silently change the plan',()=>{
  assert.throws(()=>summarizePairs([first,first]));
  assert.throws(()=>summarizePairs([{...first,repetitions:3},{...first,repetitions:3,repetition:2,revision:'v2'}]));
});

test('blind preferences remain separate from task failures and incomplete comparisons',()=>{
  const samples:Sample[]=[1,2,3].map(repetition=>({...first,repetitions:3,repetition,
    preference:repetition===3?'loss':'win',failure:repetition===2}));
  const [complete]=summarizePairs(samples).cases;
  assert.deepEqual(complete.preference,{wins:2,ties:0,losses:1,unconfirmed:0,outcome:'improved'});
  assert.deepEqual(complete.failures,[2]);
  const [partial]=summarizePairs(samples.slice(0,2)).cases;
  assert.equal(partial.preference?.outcome,'unconfirmed');
  assert.equal(partial.preference?.unconfirmed,1);
});
test('recompute stability and average from the same observations',()=>{
  const samples=[1,2,3].map(repetition=>({...first,repetition,repetitions:3,after:Number(repetition!==3)}));
  assert.equal(summarizePairs(samples,'mean').cases[0].candidate,2/3);
  assert.equal(summarizePairs(samples,'all').cases[0].candidate,0);
});

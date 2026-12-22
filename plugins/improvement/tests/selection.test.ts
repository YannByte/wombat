import {eligibility} from '@wombat/improvement';
import type {EvaluationRun} from '../src/contracts.js';
import assert from 'node:assert/strict';
import test from 'node:test';
test('an optional result can neither qualify nor veto a candidate',()=>{
  const evaluate=(goal:string,indicator:string)=>eligibility({status:'completed',candidate:{},comparisons:[
    {criterionId:'required',outcome:goal},{criterionId:'readability',mandatory:false,outcome:indicator},
  ]} as EvaluationRun);
  for (const outcome of ['unconfirmed','regressed','criterion_failed']) {
    assert.equal(evaluate('improved',outcome),'improved');
    assert.equal(evaluate(outcome,'improved'),outcome);
  }
  assert.equal(evaluate('baseline_passed','improved'),'NO_IMPROVEMENT');
});

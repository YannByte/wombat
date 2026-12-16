import {eligibility,validationDecision} from '@wombat/improvement';
import type {EvaluationRun} from '@wombat/protocol';
import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizePairs,type Sample} from '@wombat/evaluation';

const first:Sample={caseId:'a',revision:'r',purpose:'improve',repetition:1,repetitions:1,
  threshold:0,metric:'task_pass',before:0,after:1};
test('a required regression vetoes the selected delivery regardless of observed gains',()=>{
  assert.equal(validationDecision(summarizePairs([first])),'improved');
  assert.equal(validationDecision(summarizePairs([first,{...first,caseId:'format',purpose:'preserve',
    before:1,after:0,regression:true}])),'VALIDATION_REGRESSION');
});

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

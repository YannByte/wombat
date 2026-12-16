import assert from 'node:assert/strict';
import test from 'node:test';
import {evaluate} from '../src/domain/rules.js';
import {ruleIndex,type Rule} from '../src/domain/rule.js';

const rule:Rule={
  id:'instruction.entry',revision:'1',scope:'workspace',effect:'defect',maturity:'documented',facts:'entry',
  input:'instructions',inspect:()=>[],
  judge:fact=>fact.state==='unknown'?'unconfirmed':fact.state==='present'?'passed':'issue',
};
const scope={project:'/project',cwd:'/project',agent:'codex'} as const;
const subject={identity:'entry',rule:rule.id,state:'unknown',message:'Entry',evidence:[]} as const;

test('staticCheck rejects ambiguous or incomplete rule definitions',()=>{
  const group={rules:[rule]};
  assert.throws(()=>ruleIndex([group,group]),/Duplicate/);
  assert.throws(()=>ruleIndex([{...group,rules:[{...rule,revision:''}]}]),/Invalid/);
});

test('rechecking preserves subject identity across revisions and distinguishes agents and unknown facts',()=>{
  const prior=evaluate(scope,{...subject,evidence:[]},rule);
  assert.equal(prior.status,'unconfirmed');
  const next=evaluate(scope,{...subject,state:'missing',evidence:[]},{...rule,revision:'2'});
  assert.equal(next.status,'issue');
  assert.equal(next.id,prior.id);
  assert.equal(next.revision,'2');
  assert.notEqual(evaluate({...scope,agent:'dsh'},{...subject,evidence:[]},rule).id,prior.id);
});

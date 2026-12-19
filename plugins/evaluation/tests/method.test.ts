import assert from 'node:assert/strict';
import test from 'node:test';
import type {EvaluationPlan,SuiteRow} from '@wombat/protocol/contracts';
import {baselineKey} from '../src/services/task-plan.js';
import {summarizeSuite} from '../src/services/summary.js';

test('a new Solver requires fresh evidence even with matching grades',()=>{
  const first={criteria:[],solverSha256:'native',scoringSha256:'initial'} as unknown as EvaluationPlan;
  assert.notEqual(baselineKey(first),baselineKey({...first,solverSha256:'interactive'}));
  const revised={...first,scoringSha256:'revised'};
  assert.notEqual(baselineKey(first),baselineKey(revised));
  assert.equal(baselineKey(first,true,'revised'),baselineKey(revised));
});

test('a method cannot erase a known regression or report improvement with a missing pair',()=>{
  const row:SuiteRow={caseId:'case',revision:'v1',title:'Report',target:'AGENTS.md',caseType:'task',
    purpose:'improve',repetition:1,repetitions:3,threshold:0,status:'completed',scopeSha256:'scope',
    sessions:2,minimumSessions:2,plannedChecks:1,pair:{before:1,after:0,failure:true,regression:true}};
  const suite={rows:[row],reduction:'mean' as const};
  for (const hide of [true,false]) {
    assert.throws(()=>summarizeSuite({summarize(samples,reduction) {
      assert.equal('target' in samples[0],false);
      samples[0].regression=false;
      const outcome=hide?'unconfirmed':'improved';
      const common={purpose:row.purpose,metric:'task_pass' as const,planned:3,valid:1};
      return {reduction,cases:[{...common,caseId:'case',revision:'v1',baseline:1,candidate:0,minimum:0,delta:-1,
        failures:[1],regressions:hide?[]:[1],gaps:['2:MISSING_PAIR','3:MISSING_PAIR'],outcome}],
        totals:[{...common,completeCases:0,counts:{improved:0,unchanged:0,regressed:0,incomparable:0,unconfirmed:1}}]};
    }},suite),{code:'CHANGE_UNVERIFIED'});
  }
  assert.equal(row.pair?.regression,true);
});

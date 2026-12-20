import assert from 'node:assert/strict';
import test from 'node:test';
import type {EvaluationPlan,SuiteRow} from '@wombat/protocol/contracts';
import {caseDesign,suiteDesign,taskDesign} from '../src/services/design.js';
import type {Evaluator} from '../src/ports/evaluator.js';
import {baselineKey} from '../src/services/task-plan.js';
import {summarizeSuite} from '../src/services/summary.js';

test('a new interaction procedure requires fresh evidence even with matching grades',()=>{
  const first={criteria:[],interactionSha256:'native',scoringSha256:'initial'} as unknown as EvaluationPlan;
  assert.notEqual(baselineKey(first),baselineKey({...first,interactionSha256:'interactive'}));
  const revised={...first,scoringSha256:'revised'};
  assert.notEqual(baselineKey(first),baselineKey(revised));
  assert.equal(baselineKey(first,true,'revised'),baselineKey(revised));
});

test('a method cannot erase a known regression or report improvement with a missing pair',()=>{
  const row:SuiteRow={caseId:'case',revision:'v1',title:'Report',target:'AGENTS.md',caseType:'task',metric:'task_pass',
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

test('method defaults fill unspecified settings and cannot override explicit conditions',()=>{
  const method={case:()=>({metric:'task_pass' as const,repetitions:3 as const,purpose:'preserve' as const,threshold:0.4})};
  const mode='regression' as const;
  assert.deepEqual(caseDesign(method,{mode,caseType:'task'}),method.case());
  assert.throws(()=>caseDesign(method,{mode,caseType:'skill_trigger'}),{code:'INVALID_ARGUMENT'});
  for (const constraint of [{repetitions:1 as const},{purpose:'observe' as const},{threshold:0}])
    assert.throws(()=>caseDesign(method,{mode,caseType:'task',...constraint}),{code:'INVALID_ARGUMENT'});
  const suite=()=>({models:['new','old'],pairing:'model' as const,reduction:'all' as const});
  assert.throws(()=>suiteDesign({suite},{mode:'model_upgrade',change:false,baselineModel:'old',candidateModel:'new'}),{code:'INVALID_ARGUMENT'});
  const task:Evaluator['task']=()=>({variants:['candidate','baseline'],content:false,blind:false,
    reviewPolicy:{discovery:false,followup:false,conflict:false}});
  const input={mode:'compare' as const,content:false,blind:false,probe:false,reuseBaseline:false};
  assert.deepEqual(taskDesign({task},input).variants,['candidate','baseline']);
  assert.throws(()=>taskDesign({task},{...input,reuseBaseline:true}),{code:'INVALID_ARGUMENT'});
  assert.throws(()=>taskDesign({task},{...input,content:true}),{code:'INVALID_ARGUMENT'});
});

function sample(caseId:string,repetition:number,repetitions:1|3,before:number,after:number):SuiteRow {
  return {caseId,revision:'v1',title:'Report',target:'AGENTS.md',caseType:'task',metric:'task_pass',
    purpose:'improve',repetition,repetitions,threshold:0,status:'completed',scopeSha256:'scope',
    sessions:2,minimumSessions:2,plannedChecks:1,pair:{before,after,failure:!after,regression:before>after}};
}

test('summary checks both sides against samples and rejects reversed or invented totals',()=>{
  const suite={rows:[sample('a',1,1,1,0)],reduction:'mean' as const};
  const common={purpose:'improve' as const,metric:'task_pass' as const,planned:1,valid:1};
  const report:ReturnType<Evaluator['summarize']>={reduction:'mean',cases:[{...common,caseId:'a',revision:'v1',
    baseline:1,candidate:0,minimum:0,delta:-1,failures:[1],regressions:[1],gaps:[],outcome:'regressed'}],
    totals:[{...common,completeCases:1,delta:-1,counts:{improved:0,unchanged:0,regressed:1,incomparable:0,unconfirmed:0}}]};
  const run=()=>summarizeSuite({summarize:()=>report},suite);
  assert.deepEqual(run(),report);
  report.totals[0].delta=1;
  assert.throws(run,{code:'CHANGE_UNVERIFIED'});
  Object.assign(report.cases[0],{baseline:0,candidate:1,minimum:1,delta:1,outcome:'improved'});
  Object.assign(report.totals[0].counts,{improved:1,regressed:0});
  assert.throws(run,{code:'CHANGE_UNVERIFIED'});
});

test('totals weight complete cases equally, preserve gaps and use the frozen reduction',()=>{
  const rows=[sample('a',1,1,1,0),sample('b',1,3,0,1),sample('b',2,3,0,1),sample('b',3,3,0,0),sample('c',1,3,1,0)];
  const common={purpose:'improve' as const,metric:'task_pass' as const};
  const base={...common,caseId:'a',revision:'v1',planned:1,valid:1,baseline:1,candidate:0,delta:-1,
    minimum:0,failures:[1],regressions:[1],gaps:[],outcome:'regressed' as const};
  const report:ReturnType<Evaluator['summarize']>={reduction:'mean',cases:[base,
    {...base,caseId:'b',planned:3,valid:3,baseline:0,candidate:2/3,delta:2/3,failures:[3],regressions:[],outcome:'improved'},
    {...base,caseId:'c',planned:3,gaps:['2:MISSING_PAIR','3:MISSING_PAIR'],outcome:'unconfirmed'}],
    totals:[{...common,planned:7,valid:5,completeCases:2,delta:(-1+2/3)/2,
      counts:{improved:1,unchanged:0,regressed:1,incomparable:0,unconfirmed:1}}]};
  const run=()=>summarizeSuite({summarize:()=>report},{rows,reduction:report.reduction});
  assert.deepEqual(run(),report);
  report.totals[0].delta=0.25;
  assert.throws(run,{code:'CHANGE_UNVERIFIED'});
  report.totals[0].delta=(-1+2/3)/2;
  report.reduction='all';
  assert.throws(run,{code:'CHANGE_UNVERIFIED'});
  Object.assign(report.cases[1],{candidate:0,delta:0,outcome:'unchanged'});
  Object.assign(report.totals[0].counts,{improved:0,unchanged:1});
  report.totals[0].delta=-0.5;
  assert.deepEqual(run(),report);
  report.cases[2].gaps=['1:MISSING_PAIR','2:MISSING_PAIR'];
  assert.throws(run,{code:'CHANGE_UNVERIFIED'});
});

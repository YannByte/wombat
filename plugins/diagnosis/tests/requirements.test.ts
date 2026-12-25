import test from 'node:test';
import assert from 'node:assert/strict';
import type {ExecutionRecord,Observation} from '@wombat/workspace';
import {hash,trace} from '../src/domain/trace.js';
import {observe} from '../src/domain/behavior.js';
import {consolidate} from '../src/domain/consolidate.js';
import {screeningInput,investigation,hostEvidence,screeningContract} from '../src/domain/inquiry.js';
import {attribute,contract,eligible,groupingContract,groupingInput,groupingScopes,verifyGrouping} from '../src/domain/attribution.js';

function fixture(goal:string,id='a',exit=0,extra:Partial<ExecutionRecord>={}){
  return trace({id,reference:'PRIVATE.jsonl',version:hash(id),ended:132,outcome:'completed',goal,gaps:[],
    events:[{phase:'context',text:goal,location:'0'},...command('npm test',1,exit),
      {phase:'submission',text:'PRIVATE_MARKER',location:'9'}],...extra});
}
function command(command:string,n:number,exit:number):Observation[]{
  const call=String(n);
  return [{location:call,call,phase:'request',name:'exec_command',command,request:{message:command}},
    {location:String(n+1),call,phase:'response',exit}];
}
function conclusion(step:string){
  return {failure_manifestation:'The requested check failed.',evidence:[step],candidate_responsible_steps:[],
    responsible_steps:[],failure_reason:null,agent_design_issue:null,affected_component:null,defect_class:null,
    implicated_harness_layers:[],counterevidence:[],severity:null,confidence:null,gaps:[]};
}
test('the model contract accepts verbatim paths, account names and long identifiers',()=>{
  const value=import.meta.filename+'/@test/credential-'+hash(import.meta.filename);
  const view=fixture('Check '+value,'original',1);
  const detail=observe(view)[0];
  const row={...conclusion(detail.evidence[0]),failure_reason:value,verification_test:value};
  const result=attribute(view,[detail],{diagnoses:[row],gaps:[]})!;
  assert.equal(result.incomplete,false);
  assert.equal(result.output[0].reason,value);
  assert.equal(investigation(view).data.goal.description,'Check '+value);
});

test('A. Both roles compare independent command requirements with results and the completion boundary',()=>{
  for(const [single,all] of [['Run npm test','Run npm test and npm run typecheck'],
    ['请执行 npm test','请执行 npm test 和 npm run typecheck'],
    ['请执行 npm test','请分别执行 npm test 和 npm run typecheck。']]){
    const one=fixture(single),full=fixture(all),partial=fixture(all,'a',0,{gaps:['REQUEST_COVERAGE_UNKNOWN']});
    for(const view of [one,full,partial]){
      assert.equal(eligible(view),true);
      const screen=screeningInput([view]).executions[0],pack=investigation(view);
      assert.deepEqual(screen.goal,pack.data.goal);
      assert.equal(pack.contract.includes('Coverage: which requested'),view!==one);
      assert.equal(screen.goal.outcomeEvidence.lastResult,view.steps[1].id);
      assert.equal(screen.goal.outcomeEvidence.submission,view.steps[2].id);
      assert.doesNotMatch(pack.contract,/PRIVATE_MARKER/);
      assert.equal(screen.goal.version,view.version);
      assert.equal(screen.goal.requirements[0].status,'passed');
      assert.equal(screen.goal.requirements[1]?.status,view===one?undefined:view===full?'omitted':'not_observed');
      assert.equal(screen.goal.description,view.description);
      assert.match(pack.blocks.get(view.steps[2].id)!,/PRIVATE_MARKER/);
    }
    assert.equal(observe(one).length,0);
    assert.equal(observe(partial).length,0);
    assert.equal(observe(full)[0].omission,'npm run typecheck');
    const row={...conclusion(full.steps.at(-1)!.id),omitted_requirement:'npm run typecheck',failure_manifestation:'Typecheck was omitted.'};
    assert.equal(attribute(full,observe(full),{diagnoses:[row],gaps:[]})!.incomplete,false);
    for(const omitted_requirement of [undefined,'npm run typecheck']){
      const invalid={...row,omitted_requirement,evidence:[partial.steps[1].id]};
      assert.ok(attribute(partial,[],{diagnoses:[invalid],gaps:[]})!.incomplete);
    }
  }
  assert.match(screeningContract,/every command succeeded/);
  assert.match(contract,/suite_not_started/);
  assert.match(groupingContract,/independent tasks/);
});

test('B. Prohibitions, ordering, corrections, criteria and truncated or private goals',()=>{
  for(const text of ['Run npm test but do not run npm run typecheck','请执行 npm test，不要执行 npm run typecheck']){
    const view=fixture(text);
    assert.equal(view.requirements[1].mode,'forbidden');
    assert.equal(view.requirements[1].status,'respected');
    assert.deepEqual(observe(view),[]);
    const reversed=fixture(text,'b',0,{events:[...command('npm run typecheck',1,0),...command('npm test',3,0)]});
    assert.equal(reversed.requirements[1].status,'violated');
    assert.equal(reversed.calls[0].forbidden,true);
  }
  for(const goal of ['Do not run npm test or npm run typecheck','不执行 npm test 和 npm run typecheck']){
    const view=fixture(goal);
    assert.deepEqual(view.requirements.map(r=>r.mode),['forbidden','forbidden']);
    assert.ok(!view.requirements.some(r=>r.status==='omitted'));
  }
  const goal='Run npm test and npm run typecheck';
  const events=[...command('npm run typecheck',1,0),...command('npm test',3,0)];
  assert.deepEqual(fixture(goal,'x',0,{events}).requirements.map(r=>r.status),['passed','passed']);
  for(const v of [fixture(goal,'x',0,{gaps:['TRACE_LIMIT']}),fixture(goal+' /Users/PRIVATE_MARKER key=TOKENVALUE'),
    fixture(goal+' '.repeat(8001))]){
    assert.equal(v.requirements[1].status,'not_observed');
    assert.equal(hostEvidence(investigation(v)).data.goal.description,v.description);
  }
  const corrected=fixture(goal,'x',0,{events:[...events,{phase:'context',location:'5',text:'不要运行 npm run typecheck'},
    {phase:'update',location:'6',verdict:'fail',criterion:'PRIVATE_MARKER'}]});
  const projected=investigation(corrected).data.goal;
  assert.equal(projected.corrections[0].requirements[0].mode,'forbidden');
  assert.equal(projected.criteria[0].verdict,'fail');
  assert.equal(projected.criteria[0].criterion,'PRIVATE_MARKER');
  assert.equal(projected.corrections[0].text,'不要运行 npm run typecheck');
});

function anchored(id:string,wording:string,version='1',mechanism='Placeholder',conditions='same',taskId=id){
  const events=command('npm test',1,1);
  events[1].anchor={role:'used',asset:'package',location:'scripts.test',version,layers:['V'],mechanism,effect:'suite_not_started'};
  const view=fixture('Run npm test',id,1,{events,conditions,taskId});
  const step=view.steps[0].id;
  const row={...conclusion(step),failure_manifestation:'npm test ran, but the test suite did not run.',
    failure_reason:'The script stopped before test discovery.',agent_design_issue:wording,affected_component:'scripts.test',
    candidate_responsible_steps:[step],responsible_steps:[step],defect_class:'verification',implicated_harness_layers:['V'],
    verification_test:'Run the same suite on a clean install.',expected_change:'A test report is produced.'};
  const checked=attribute(view,observe(view),{diagnoses:[row],gaps:[]})!;
  assert.equal(checked.incomplete,false);
  return {view,row,detail:checked.output[0]};
}
test('C. Verified placeholder effects are not absent calls. Gaps do not license forged responsibility',()=>{
  const {view,row,detail}=anchored('1','A placeholder exits first.');
  assert.equal(screeningInput([view]).executions[0].anchors[0].effect,'suite_not_started');
  assert.match(investigation(view).contract,/Script evidence:/);
  assert.match(investigation(view).contract,/Verification: locate/);
  assert.equal(detail.expectedChange,row.expected_change);
  assert.equal(detail.responsibilities?.[0].component,'scripts.test');
  const unbound=fixture('Run npm test','1',1,{events:command('npm test',1,1)});
  const report=attribute(unbound,observe(unbound),{diagnoses:[{...conclusion(unbound.steps[0].id),
    gaps:['No historical implementation']}],gaps:['Unknown cause']})!;
  assert.equal(report.incomplete,false);
  assert.deepEqual(report.output[0].reviewGaps,['Unknown cause','No historical implementation']);
  assert.deepEqual(report.output[0].responsible,[]);
  for(const invalid of [{evidence:['fake']},{responsible_steps:['fake']},{affected_component:'elsewhere'},
    {counterevidence:row.evidence},{failure_manifestation:'npm test did not run.'},{defect_class:'other'},{severity:'severe'}])
    assert.ok(attribute(view,observe(view),{diagnoses:[{...row,...invalid}],gaps:[]})!.incomplete);
  assert.ok(attribute(unbound,observe(unbound),{diagnoses:[row],gaps:[]})!.incomplete);
  for(const failure_manifestation of ['未调用测试运行器','测试套件未启动','未执行测试用例','The test runner was not invoked.',
    'npm test did not invoke the test runner.','The test suite did not run.','Tests never ran.','No tests ran.']){
    const result=(v:typeof view)=>attribute(v,observe(v),{diagnoses:[{...conclusion(v.steps[0].id),failure_manifestation}],gaps:[]});
    assert.equal(result(view)?.incomplete,false,failure_manifestation);
    assert.equal(result(unbound)?.incomplete,true,failure_manifestation);
  }
  for(const failure_manifestation of ['未调用 npm test','未调用测试运行器且未运行类型检查','The suite did not run and typecheck was skipped.'])
    assert.equal(attribute(view,observe(view),{diagnoses:[{...row,failure_manifestation}],gaps:[]})?.incomplete,true);
  const unsupported={...conclusion(unbound.steps[0].id),failure_manifestation:row.failure_manifestation};
  assert.ok(attribute(unbound,observe(unbound),{diagnoses:[unsupported],gaps:[]})!.incomplete);
});

test('D. Semantic agreement requires the same historical mechanism, scope and independent support',()=>{
  const first=anchored('one','The test script exits immediately.');
  function group(other:typeof first){
    const members=[first.detail,other.detail],scopes=groupingScopes([first.view,other.view]);
    const input=groupingInput('V',members,scopes);
    const flaw={diagnosis_ids:members.map(m=>m.id),common_root_cause:'A placeholder prevents test discovery.',
      evidence:members.flatMap(m=>m.evidence),counterevidence:[]};
    assert.equal(input.items.length,2);
    return verifyGrouping(members,{flaws:[flaw],unmerged:[]},'V',[],scopes);
  }
  const good=anchored('two','No test runner is invoked by the placeholder.');
  assert.ok(group(good));
  for(const key of ['asset','version','location'] as const){
    const changed=structuredClone(good);
    changed.detail.steps[0].anchors![0][key]=hash('changed');
    assert.ok(!group(changed));
  }
  for(const other of [anchored('two','Other','2'),anchored('two','Other','1','Different mechanism'),
    anchored('two','Other','1','Placeholder','changed'),anchored('two','Other','1','Placeholder','same','one'),
    {...good,detail:{...good.detail,counterevidence:good.detail.evidence}}])assert.ok(!group(other));
});

test('E. Equivalent goals keep clean peers. Extra requirements, prohibitions and incomplete traces do not',()=>{
  const views=['Run npm test','Run npm test','Run npm test','Please run npm test.','Execute npm test','请执行 npm test']
    .map((goal,i)=>fixture(goal,String(i),i<3?1:0));
  views.push(fixture('Run npm test but never deploy','7'),fixture('Run npm test and npm run build','8',0,{gaps:['TRACE_LIMIT']}),
    fixture('Run npm test','9',0,{gaps:['TRACE_LIMIT']}),fixture('Run npm test','10',0,{conditions:'other'}));
  const [issue]=consolidate('example',[],views,views.flatMap(observe));
  assert.deepEqual([issue.affected,issue.comparable,issue.counterexamples.length,issue.inconclusive],[3,6,3,1]);
});

test('uncertainty about a cause cannot excuse an unsupported execution claim',()=>{
  const view=fixture('Run npm test');
  assert.equal(view.steps[1].result,'success');
  const check=(failure_manifestation:string)=>attribute(view,[],{
    diagnoses:[{...conclusion(view.steps[1].id),failure_manifestation}],gaps:[]})?.incomplete;
  for(const claim of ['Tests never ran. Root cause unknown.','Root cause unknown and tests never ran.',
    'Tests never ran because the cause is unclear.','未运行测试且原因尚不清楚','无法确认原因但未运行测试',
    'It is unclear whether lint was skipped and tests never ran.','尚不清楚是否跳过了检查，未运行测试。',
    'It is unclear whether lint was skipped because tests never ran.','未运行测试的原因无法确认。',
    '无法确认是否有日志，因为未运行测试。','尚不清楚是否有日志所以未运行测试。'])
    assert.equal(check(claim),true,claim);
  for(const question of ['It is unknown whether typecheck was skipped.','Whether typecheck was skipped is unclear.',
    '无法确认是否跳过了类型检查。','是否跳过了类型检查尚不清楚。'])
    assert.equal(check(question),false,question);
});

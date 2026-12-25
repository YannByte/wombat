import {digest} from '@wombat/runtime';
import {proposal,validSnapshot} from '../src/domain/explore.js';
import {inquiryLoop,investigation,type Investigation} from '../src/domain/inquiry.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {trace,hash,facets,backtrack,contextMatches,semanticInput,semanticLinks} from '../src/domain/trace.js';
import {attribute,verifyGrouping,modelInput,eligible} from '../src/domain/attribution.js';
import {observe} from '../src/domain/behavior.js';
import {consolidate} from '../src/domain/consolidate.js';
import {attributionHandoff,type Stage} from '../src/services/attribution-handoff.js';
import type {DiagnosisStorage} from '../src/storage.js';
import type {DiagnosisResult} from '../src/contracts.js';
import type {RecordStore} from '@wombat/runtime';
import type {Observation,HistorySource,ExecutionRecord} from '@wombat/workspace';

function fixture(id:string,events:Observation[],goal='Run tests'){
  return trace({id,version:hash(id),reference:'native.jsonl',goal,ended:1000,outcome:'completed',events,gaps:[]});
}
test('CLI inspections require an exact section, a linked step and an observed read',()=>{
  const view=fixture('opportunity',[{location:'1',phase:'request',call:'x',command:'pnpm verify',directory:'/project'},
    {location:'2',phase:'result',call:'x',exit:0}]);
  const text='runChecks(input);';
  const snapshot={project:'/project',partial:false,sources:[
    {source:'scripts/check.ts',version:digest(text),kind:'workflow' as const,text,entries:['verify']},
    {source:'scripts/other.ts',version:digest(text),kind:'workflow' as const,text,entries:['verify:other']}]};
  assert.ok(validSnapshot(snapshot,'/project'));
  assert.equal(validSnapshot(snapshot,'/elsewhere'),false);
  const {blocks,inspection,data}=investigation(view,new Map(),snapshot);
  const log:Investigation={execution:view.execution,reads:[],bytes:0,turns:0};
  const read=inquiryLoop(blocks,log,4);
  const id=data.harness[0].sections[0].id,step=view.steps[0].id;
  const idea={asset:id,step,line:1,quote:text,change:'Check input first',protect:'Retain all checks'};
  const inspected={asset:id,line:1,quote:text,conclusion:'The command already runs checks.'};
  const verdict=(...inspections:unknown[])=>attribute(view,[],{diagnoses:[],gaps:[],inspections},inspection,log.reads);
  assert.equal(verdict(inspected),undefined);
  assert.equal(proposal(idea,inspection,[step],log.reads),undefined);
  assert.deepEqual(read({inspect:id},{status:'observed',total:1})?.evidence.lines,[text]);
  assert.equal(verdict(inspected)?.inspections[0].version,digest(text));
  assert.deepEqual(verdict(inspected)?.output,[]);
  for(const patch of [{line:2},{quote:'wrong quote'},{source:'x'},{asset:'other'}])assert.equal(verdict({...inspected,...patch}),undefined);
  assert.equal(verdict(inspected,inspected),undefined);
  assert.equal(proposal(idea,inspection,[step],log.reads)?.source,'scripts/check.ts');
  assert.equal(proposal({...idea,asset:data.harness[1].sections[0].id},inspection,[step]),undefined);
  assert.equal(read({inspect:'../files'},{status:'observed',total:2}),undefined);
  assert.equal(log.stop,'INVALID_EVIDENCE');
  snapshot.sources[0].text='edited';
  assert.equal(validSnapshot(snapshot,'/project'),false);
  const other=fixture('reading',[{location:'1',phase:'request',call:'x',command:'cat scripts/check.ts',directory:'/project'},
    {location:'2',phase:'result',call:'x',exit:0}]);
  assert.ok(investigation(other,new Map(),snapshot).data.harness.every(f=>!f.steps.length));
});

function attempts(n:number,used=false){
  const events:Observation[]=[];
  for(let i=0;i<=n;i++){
    const call=String(i);
    events.push({location:String(i*2),phase:'request',command:i===n&&n?'pnpm test':'npm test',call,
      anchor:used&&i===0?{asset:'Skill',version:'v4',role:'used',mechanism:'Wrong directory',location:'32',layers:['C']}:undefined},
      {location:String(i*2+1),phase:'result',call,exit:i===n?0:1,durationMs:100});
  }
  return events;
}
test('native order, call identity, effects, incomplete records and branch cycles',()=>{
  const events=attempts(1);
  events[1].effect={target:'a',before:'v1',after:'v2',status:'observed',scope:'file'};
  const v=fixture('A',events);
  assert.deepEqual(v,fixture('A',[events[3],events[1],events[0],events[2],events[0]]));
  assert.equal(v.steps[0].result,'failure');
  assert.equal(v.steps[0].effect,'observed');
  assert.equal(v.steps[1].effect,'unknown');
  assert.ok(v.links.every(e=>e.family==='temporal'));
  assert.equal(observe(v)[0].recovery.length,1);
  const conflict=fixture('A',[...events,{location:'5',phase:'result',call:'0',exit:0}]);
  assert.equal(conflict.steps[0].result,'unknown');
  assert.deepEqual(observe(conflict),[]);
  const orphan=fixture('A',[events[1],events[2]]);
  assert.deepEqual(orphan.steps.map(s=>s.result),['unknown','unknown']);
  assert.ok(orphan.gaps.includes('ORPHAN_RESPONSE'));
  const one=fixture('A',events.map(e=>({...e,step:'1'})));
  assert.equal(one.steps.length,1);assert.equal(one.calls.length,2);
  events[0].links=[{from:'2',family:'control-flow',basis:'branch'}];
  events[2].links=[{from:'0',family:'control-flow',basis:'branch'}];
  const cycle=fixture('A',events);
  assert.ok(backtrack(cycle,[cycle.steps[0].id]).gaps.includes('CYCLE'));
  assert.ok(backtrack(cycle,[cycle.steps[0].id],1).gaps.includes('BACKTRACK_LIMIT'));
  const split=fixture('A',events.map((e,i)=>({...e,thread:i%2?'other':'main'})));
  assert.ok(split.calls.every(c=>c.step.result==='unknown'));
});
test('the verification target separates suites, directories and completed retry sequences',()=>{
  for(const [directory,command,exit,retries] of [
    ['frontend','npm test',0,1],['frontend','pnpm test',0,1],
    ['backend','npm test',0,0],['backend','pytest',0,0],['backend','npm test',1,0],
    ['frontend','pytest',0,0],['frontend','npm run test:other',0,0],
  ] as const){
    const events=attempts(1);
    events[0].directory='frontend';events[2].directory=directory;
    events[2].command=command;events[3].exit=exit;
    const view=fixture('multi',events,'Run tests independently in frontend and backend. Both suites must pass.');
    const details=observe(view);
    assert.equal(details.length,exit===1?2:1);
    const issues=consolidate('run',[],[view],details);
    assert.equal(issues.length,details.length);
    for(const issue of issues)assert.equal(issue.retries,retries);
    assert.equal(details[0].recovery.length,retries);
    if(exit===1){
      const row={failure_manifestation:'Both failed.',evidence:details.flatMap(d=>d.evidence),
        candidate_responsible_steps:[],responsible_steps:[],counterevidence:[],gaps:[],severity:null,confidence:null};
      assert.equal(attribute(view,details,{diagnoses:[row],gaps:[]})?.incomplete,true);
    }
  }
  const events=attempts(3);
  events[3].exit=0;
  const v=fixture('twice',events);
  assert.equal(consolidate('run',[],[v],observe(v))[0].retries,2);
});
test('an independent failure cannot erase a verified counterexample for the other target',()=>{
  function pair(id:string,failed:number){
    const events=attempts(1);
    events[0].directory='frontend';events[2].directory='backend';events[2].command='npm test';
    events[1].exit=failed;events[3].exit=1-failed;
    return fixture(id,events);
  }
  const views=[pair('A',0),pair('B',1)];
  const issues=consolidate('run',[],views,views.flatMap(observe));
  assert.equal(issues.length,2);
  for(const row of issues)assert.deepEqual([row.affected,row.comparable,row.retries,row.unresolved],[1,2,0,1]);
});
test('task clauses keep unrelated constraints local and report failures without guessing intent',()=>{
  for(const goal of ['运行测试','分别运行测试','运行测试，不要发布','跑一下测试','请执行测试并汇报结果',
    'Run tests. Do not deploy.','Do not publish, then run tests','Run tests and do not deploy']){
    const view=fixture('task',attempts(1),goal);
    assert.equal(observe(view)[0]?.recovery.length,1,goal);
    assert.equal(view.unconfirmedFailures,0);
  }
  for(const goal of ['不要运行测试','请别运行测试','别跑测试','Do not run tests','Verify the installation','Never run npm test']){
    const view=fixture('task',attempts(1),goal);
    assert.deepEqual(observe(view),[],goal);
    assert.equal(view.unconfirmedFailures,1);
    assert.ok(view.gaps.includes('EXPECTATION_UNCONFIRMED'));
  }
  const direct=fixture('direct',attempts(1),'Run npm test. Do not publish.');
  assert.equal(observe(direct).length,1);
});
test('recovery totals and titles are independent of input order',()=>{
  const a=fixture('recovered',attempts(1)),b=fixture('failed',attempts(1).slice(0,2)),c=fixture('passed',attempts(0));
  const summary=(views:ReturnType<typeof fixture>[])=>consolidate('run',[],views,views.flatMap(observe))[0];
  const issue=summary([a,b,c]);
  assert.deepEqual(issue,summary([b,a,c]));
  assert.deepEqual([issue.recovered,issue.unresolved,issue.affected,issue.comparable,issue.retries],[1,1,2,3,1]);
  assert.doesNotMatch(issue.title,/succeeded/);
});

test('test arguments distinguish suites and retain the exact arguments',()=>{
  for(const command of ['pytest -q','go test ./...','npm test -- --runInBand','pnpm run test:unit','python -m pytest private.py']){
    const events=attempts(1);
    events[0].command=command;
    const view=fixture('private',events,'请跑一下测试');
    const [detail]=observe(view);
    assert.equal(detail.recovery.length,0,command);
    assert.equal(detail.steps[0].command,command);
    assert.equal(modelInput(view).steps[0].command,command);
  }
});
test('context probes never cross fields and retain the last six eligible sources',()=>{
  for(const length of [39,40,240,241]){
    const text='A'.repeat(length);
    const earlier:Observation[]=Array.from({length:7},(_,i)=>({location:String(i),phase:'context',text}));
    const target:Observation={location:'8',phase:'model',request:{context:'a'.repeat(Math.min(length,240))}};
    assert.deepEqual(contextMatches(earlier,target).map(m=>m.source),length<40?[]:['1','2','3','4','5','6']);
    target.request={context:'a'.repeat(20),summary:'a'.repeat(20)};
    assert.deepEqual(contextMatches(earlier,target),[]);
  }
});
test('six of twelve, ten retries, separate supported mechanism and unverifiable attribution',()=>{
  const views=Array.from({length:12},(_,i)=>fixture(String(i),attempts(i<6?i===0?10:1:0,i<2)));
  const signals=views.flatMap(observe);
  const [issue]=consolidate('run',[],views,signals);
  assert.equal(issue.affected,6);assert.equal(issue.comparable,12);assert.equal(issue.retries,15);
  assert.equal(issue.durationMs,1500);
  const enriched=views.slice(0,6).map((view,i)=>{
    const id=view.steps[0].id;
    const row={failure_manifestation:'Tests failed before recovery.',evidence:[id],candidate_responsible_steps:[id],
      responsible_steps:[id],failure_reason:'The root entry failed.',agent_design_issue:'Wrong directory',
      affected_component:id,defect_class:'context',implicated_harness_layers:['C'],counterevidence:[],
      severity:'medium',confidence:'high',gaps:[]};
    const replay=attribute(view,[signals[i]],{diagnoses:[row,row],gaps:[]})!;
    assert.equal(replay.output.length,1);
    assert.equal(replay.incomplete,i>=2);
    assert.equal(replay.output[0].layers.length,i<2?1:0);
    assert.equal(attribute(view,[],{diagnoses:[{...row,evidence:['foreign']}],gaps:[]})!.output.length,0);
    assert.ok(!JSON.stringify(modelInput(view)).includes('native.jsonl'));
    return replay.output[0];
  });
  const pair=enriched.slice(0,2);
  const accepted:import('../src/domain/attribution.js').Grouping[]=[];
  assert.equal(verifyGrouping(pair,{flaws:[],unmerged:pair.map(d=>d.id)},'C',accepted),true);
  assert.equal(consolidate('run',[],views,enriched,accepted)[0].flaws.length,0);
  const flaw={common_root_cause:'Wrong directory',diagnosis_ids:pair.map(d=>d.id),evidence:pair.map(d=>d.evidence[0])};
  assert.equal(verifyGrouping(pair,{flaws:[flaw],unmerged:[pair[0].id]},'C',accepted),false);
  assert.equal(accepted.length,0);
  assert.equal(verifyGrouping(pair,{flaws:[flaw],unmerged:[]},'C',accepted),true);
  assert.ok(!verifyGrouping(pair,{flaws:[{...flaw,evidence:flaw.evidence.slice(1)}],unmerged:[]},'C',accepted));
  assert.ok(!verifyGrouping([pair[0],{...pair[1],counterevidence:pair[1].recovery}],{flaws:[flaw],unmerged:[]},'C',accepted));
  const incompatible={...pair[1],responsibilities:pair[1].responsibilities!.map(r=>({...r,mechanism:'Wrong test target'}))};
  assert.ok(!verifyGrouping([pair[0],incompatible],{flaws:[flaw],unmerged:[]},'C',accepted));
  assert.equal(consolidate('run',[],views,enriched,accepted,[views[1].execution])[0].flaws.length,0);
  const grouped=consolidate('run',[],views,enriched,accepted);
  assert.equal(grouped[0].affected,6);assert.equal(grouped[0].comparable,12);
  assert.equal(grouped.flatMap(i=>i.flaws)[0].tasks,2);
  assert.equal(verifyGrouping(enriched,{flaws:[],unmerged:enriched.map(d=>d.id)},'C',accepted),true);
  assert.equal(verifyGrouping(enriched,{flaws:[],unmerged:enriched.map(()=>enriched[0].id)},'C',accepted),false);
});
test('overlapping failures in separate tasks count both tasks and one interval',()=>{
  const views=[100,120].map(start=>{
    const events=attempts(1);
    events[0].time=start;
    events[1].time=start+100;
    return fixture(String(start),events);
  });
  const [issue]=consolidate('run',[],views,views.flatMap(observe));
  assert.equal(issue.affected,2);
  assert.equal(issue.durationMs,120);
});

test('parallel failures are not retries and overlapping intervals count once',()=>{
  const events=attempts(2);
  events[0].time=1;events[2].time=21;
  events[1].location='2.1';events[1].time=101;
  events[3].time=121;
  events[4].time=130;
  const view=fixture('parallel',events);
  const [issue]=consolidate('run',[],[view],observe(view));
  assert.equal(issue.durationMs,120);
  assert.equal(issue.retries,1);
  const duplicate={...events[3],exit:0};
  const a=fixture('conflict',[...events,duplicate]);
  const b=fixture('conflict',[duplicate,...events]);
  assert.deepEqual(a,b);
  assert.ok(a.gaps.includes('CONFLICTING_LOCATION'));
  assert.equal(a.steps[1].result,'unknown');
});
test('semantic links require both approved spans and remain candidate evidence',()=>{
  const view=fixture('summary',[
    {location:'1',phase:'context',text:'Run all required tests'},
    {location:'2',phase:'context',text:'secret data'},
    {location:'3',phase:'model',request:{summary:'Execute the test suite'}},
  ]);
  const input=semanticInput(view)!;
  assert.equal(input.pairs.length,2);
  assert.equal(input.spans[1].text,'secret data');
  const {from,to,source,target}=input.pairs[0];
  const link={from,to,family:'data-and-context-flow',relation:'summary',evidence:[source,target]};
  assert.equal(semanticLinks(input,{links:[{...link,to:from}],gaps:[]}),undefined);
  assert.equal(semanticLinks(input,{links:[{...link,evidence:[target,source]}],gaps:[]}),undefined);
  assert.equal(semanticLinks(input,{links:[],gaps:['omission']})!.incomplete,true);
  const replay=semanticLinks(input,{links:[link,link],gaps:[]})!;
  assert.equal(replay.links.length,1);
  view.links.push(...replay.links);
  assert.deepEqual(backtrack(view,[to]).steps,[to]);
});
test('an explicit command outside the test vocabulary survives with original arguments and no guessed cause',()=>{
  const command='render --format PRIVATE';
  const view=trace({id:'release',reference:'session',goal:'Please run '+command,version:hash(command),
    ended:2000,outcome:'completed',gaps:[],events:[
      {phase:'request',location:'1',call:'a',command,time:1000},
      {phase:'result',location:'2',call:'a',exit:2,time:1200},
    ]});
  const [detail]=observe(view);
  assert.equal(detail.steps[0].durationMs,200);
  assert.equal(detail.mechanism,undefined);
  assert.equal(modelInput(view).goal.description,view.description);
  assert.equal(detail.steps[0].command,command);
  const reply={failure_manifestation:'The render command failed.',evidence:detail.evidence,
    candidate_responsible_steps:detail.evidence,responsible_steps:[],failure_reason:'The requested action returned a failure.',
    agent_design_issue:null,affected_component:null,defect_class:null,implicated_harness_layers:[],
    counterevidence:[],severity:'medium',confidence:null,gaps:[]};
  const result=attribute(view,[detail],{diagnoses:[reply],gaps:[]})!;
  assert.equal(result.output[0].reason,reply.failure_reason);
  assert.ok(result.output[0].gaps.includes('CAUSE_UNKNOWN'));
  assert.equal(observe({...view,calls:[]}).length,0);
});

test('a read does not establish responsibility and each layer retains its own evidence',()=>{
  function replay(claims:string[],supported:string[]){
    const events=attempts(1);
    const causes:Observation[]=claims.map((layer,i)=>({location:String(i),phase:'context',
      anchor:{asset:'entry '+layer,version:'v7',location:'1',role:supported.includes(layer)?'used':'loaded',layers:[layer],mechanism:'Cause '+layer}}));
    events.forEach((e,i)=>{e.location=String(i+claims.length);});
    events[0].links=causes.map(e=>({from:e.location,family:'control-flow',basis:'explicit transition'}));
    const view=fixture('release',[...causes,...events]);
    const [detail]=observe(view);
    const diagnoses=claims.map((layer,i)=>{
      const id=view.steps[i].id;
      return {failure_manifestation:detail.observation,evidence:detail.evidence,candidate_responsible_steps:[id],
        responsible_steps:[id],failure_reason:'Evidence for '+layer,agent_design_issue:'Cause '+layer,affected_component:id,
        defect_class:null,implicated_harness_layers:[layer],counterevidence:[],severity:'medium',confidence:'high',gaps:[]};
    });
    const {output}=attribute(view,[detail],{diagnoses,gaps:[]})!;
    assert.equal(consolidate('run',[],[view],output)[0].affected,1);
    assert.deepEqual(output[0].layers,supported);
    assert.equal(output[0].responsibilities?.length??0,supported.length);
    if(!supported.length)assert.ok(output[0].gaps.includes('CAUSE_UNKNOWN'));
  }
  replay(['C'],[]);
  for(const layer of ['C','T','E'])replay([layer],[layer]);
  replay(['O','L','V'],['O','L','V']);
  replay(['O','L','V'],['L','V']);
});

test('trials, unassessed peers, tasks and shared usage have independent counts',()=>{
  const events=attempts(2);
  for(const event of events){event.usageRef='turn';event.tokens=80;}
  const a=fixture('a',events),b={...fixture('b',events),task:a.task};
  const unknown=fixture('unknown',attempts(0)),trial={...fixture('sealed',events),trial:true};
  const views=[a,b,trial,unknown];
  const issues=consolidate('run',[],views,views.flatMap(observe),[],[unknown.execution]);
  assert.equal(issues.length,2);
  assert.deepEqual(issues.map(i=>[i.affected,i.inconclusive,i.tokens,i.comparable]),[[1,1,160,1],[0,0,80,undefined]]);
});

test('a launch acknowledgement is not a result and concurrent writes do not prove final state',()=>{
  const events:Observation[]=[
    {phase:'request',location:'1',step:'batch',call:'a',time:1},
    {phase:'request',location:'2',step:'batch',call:'b',time:2},
    {phase:'request',location:'3',call:'c',time:3},
    {phase:'response',location:'4',call:'c',acknowledgement:true,exit:0},
    {phase:'result',location:'5',call:'b',exit:0,time:5},
    {phase:'result',location:'6',call:'a',exit:0,time:6},
  ];
  const view=fixture('batch',events);
  assert.equal(view.steps.length,2);
  assert.equal(view.steps[0].callCount,2);
  assert.deepEqual(view.steps[0].calls?.map(c=>c.locations),[['1','6'],['2','5']]);
  assert.equal(view.steps[1].calls?.[0].acknowledgement,true);
  assert.ok(backtrack(view,['foreign']).gaps.includes('MISSING_PARENT'));
  assert.equal(view.steps[1].result,'unknown');
  assert.equal(facets(view,view.steps[0].id)?.controlFlow.length,0);
  assert.equal(facets(view,'outside'),undefined);
  events.forEach(e=>{delete e.step;});
  for(const event of events.slice(-2))event.effect={target:'report',scope:'file',status:'observed',before:'v7',after:'v8'};
  const writes=fixture('writes',events);
  assert.ok(writes.gaps.includes('CONCURRENT_WRITES'));
  assert.ok(writes.steps.every(s=>s.effect==='unknown'));
  assert.deepEqual(writes.steps.map(s=>s.result),['success','success','unknown']);
});

test('verified host trace and grouping consume only approved tasks and preserve the original coverage',async()=>{
  const records:ExecutionRecord[]=['one','two'].map(id=>({id,version:hash(id),reference:'native.jsonl',
    goal:'Run tests',ended:1000,outcome:'completed',gaps:[],events:[...attempts(1,true),
      {location:'5',phase:'context',text:'Run all required tests'},
      {location:'6',phase:'model',request:{summary:'Execute the test suite'}}]}));
  const source:HistorySource={supportsWindow:false,selected:async()=>({records,excluded:{}}),window:async()=>assert.fail()};
  const tasks=records.map(r=>({execution:hash(r.id),version:r.version,source:hash(r.reference),ended:r.ended}));
  const run={diagnosisId:'saved',history:{agent:'codex',tasks,completed:2},
    analysis:{status:'not_requested',attempts:[],sessions:0,uncovered:[]}} as unknown as DiagnosisResult;
  const saved={project:'/fixture',run,sources:['native.jsonl']};
  const entries=new Map<string,{version:number;value:unknown}>();
  const db:RecordStore={ids:()=>[],read:(kind,id)=>entries.get(kind+id),save(kind,id,value){
    assert(!entries.has(kind+id));entries.set(kind+id,{version:1,value});return 1;
  }};
  const storage=Object.assign((_:unknown,fn:(d:RecordStore)=>unknown)=>fn(db),{files:{open:()=>({})}}) as unknown as DiagnosisStorage;
  const files={handoff:()=>({inputPath:'input',baselinePath:'baseline',contractPath:'contract'})};
  const call=(execution:string,stage:Stage,reply?:unknown)=>
    attributionHandoff(storage,new AbortController().signal,saved,source,files,execution,stage,reply);
  async function answer(id:string,stage:Stage,result:unknown){
    const {handoff}=await call(id,stage);
    assert(handoff);
    const {handoffId,inputSha256,contractSha256,role,evidence}=handoff;
    const reply={handoffId,inputSha256,contractSha256,role,evidence,result,actor:'subagent',inheritance:'fresh',delegation:'authorized',gaps:[]};
    const {review}=await call(id,stage,reply);
    assert(review);
    assert.deepEqual((await call(id,stage,reply)).review,review);
    return review;
  }
  const group:Stage={role:'consolidator',layer:'C',others:[tasks[1].execution]};
  await assert.rejects(call(tasks[0].execution,group));
  const details=[];
  for(const record of records){
    const view=trace(record),id=view.steps[0].id;
    const {from,to,source,target}=semanticInput(view)!.pairs[0];
    const link={from,to,family:'data-and-context-flow',relation:'summary',evidence:[source,target]};
    await answer(view.execution,{role:'trace'},{links:[link],gaps:[]});
    const row={failure_manifestation:'Tests failed before recovery.',evidence:[id],candidate_responsible_steps:[id],
      responsible_steps:[id],failure_reason:'Wrong working directory.',agent_design_issue:'Wrong directory',
      affected_component:id,defect_class:'context',implicated_harness_layers:['C'],counterevidence:[],
      severity:'medium',confidence:'high',gaps:[]};
    const review=await answer(view.execution,{role:'diagnoser'},{diagnoses:[row],gaps:[]});
    assert('details' in review);
    assert(review.details[0].links.some(link=>link.from===from&&link.to===to&&link.family==='data-and-context-flow'));
    details.push(review.details[0]);
  }
  const flaw={common_root_cause:'Wrong directory',diagnosis_ids:details.map(d=>d.id),evidence:details.map(d=>d.evidence[0])};
  const accepted=await answer(tasks[0].execution,group,{flaws:[flaw],unmerged:[]});
  assert('groups' in accepted&&accepted.groups.length===1&&!accepted.independent);
  assert.equal(entries.size,5);
  assert.equal(run.history.completed,2);
});

test('two causes with one exit code stay separate even within the same task and command',()=>{
  const events=attempts(2);
  events[1].diagnostic={summary:'Missing package',identity:'one',packageName:'first'};
  events[3].diagnostic={summary:'Missing package',identity:'two',packageName:'second'};
  const view=fixture('multiple',events);
  const details=observe(view);
  assert.equal(details.length,2);
  assert.ok(details.every(d=>d.recovery.length===1&&d.evidence.length===1));
  const issues=consolidate('run',[],[view],details);
  assert.deepEqual(issues.map(i=>i.affected),[1,1]);
  assert.equal(new Set(issues.map(i=>i.id)).size,2);
  assert.equal(issues.reduce((sum,i)=>sum+i.durationMs!,0),200);
});

test('an unlisted failure has comparable peers only for matching goals and targets',()=>{
  const events=attempts(1);
  events[1].diagnostic={summary:'Error reported',identity:'same-error'};
  const failed=fixture('failed',events);
  const passed=fixture('passed',attempts(0));
  const peer=fixture('peer',events,'Run tests and release');
  const summary=(views:typeof failed[])=>consolidate('run',[],views,views.flatMap(observe))[0];
  const same=summary([failed,passed]);
  assert.equal(same.comparable,2);
  assert.deepEqual(same.counterexamples,[passed.execution]);
  const different=summary([failed,passed,peer]);
  assert.equal(different.affected,2);
  assert.equal(different.comparable,undefined);
  assert.deepEqual(different.counterexamples,[]);
  events[0].directory='root';
  events[2].directory='app';
  events[2].command='npm test';
  const [changed]=observe(fixture('changed',events));
  assert.equal(changed.followup?.length,1);
  assert.equal(changed.recovery.length,0);
});

test('a successful run can be investigated without a known symptom or a forced failure',()=>{
  const events=attempts(1);
  events[1].exit=0;
  events[2].command='npm test';
  const view=fixture('quiet',events);
  assert.deepEqual(observe(view),[]);
  assert.equal(eligible(view),true);
  const row={failure_manifestation:'The same check ran twice without a recorded change.',
    evidence:view.steps.map(s=>s.id),candidate_responsible_steps:[],responsible_steps:[],
    failure_reason:null,agent_design_issue:null,affected_component:null,defect_class:null,
    implicated_harness_layers:[],counterevidence:[],severity:null,confidence:null,gaps:[]};
  const result=attribute(view,[],{diagnoses:[row,row],gaps:[]})!;
  assert.equal(result.output.length,1);
  const [issue]=consolidate('run',[],[view],result.output);
  assert.equal(issue.severity,'unknown');
  assert.equal(issue.durationMs,undefined);
  assert.equal(issue.unresolved,0);
  assert.equal(issue.recovered,0);
  assert.equal(attribute(view,[],{diagnoses:[{...row,evidence:['unknown']}],gaps:[]})?.output.length,0);
  assert.equal(eligible(fixture('pending',[events[0]])),false);
});

test('evidence requests are scoped, bounded and stop on unknown metered usage',()=>{
  const blocks=new Map([['step','{}']]);
  function attempt(value:unknown,limit?:number){
    const log:Investigation={execution:'execution',reads:[],bytes:0,turns:0};
    const read=inquiryLoop(blocks,log,3,limit);
    const first=read(value,{status:'unavailable'});
    if(first)read(value,{status:'observed',total:1});
    return log;
  }
  assert.equal(attempt({inspect:'../unapproved'}).stop,'INVALID_EVIDENCE');
  assert.equal(attempt({inspect:'step',command:'edit'}).stop,'INVALID_EVIDENCE');
  assert.equal(attempt({inspect:'step'},100).stop,'USAGE_UNKNOWN');
  assert.equal(attempt({inspect:'step'}).stop,'REPEATED_READ');
});

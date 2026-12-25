import test from 'node:test';
import assert from 'node:assert/strict';
import type {Observation} from '@wombat/workspace';
import {hash,trace,type ExecutionTrace} from '../src/domain/trace.js';
import {observe} from '../src/domain/behavior.js';
import {consolidate,reportEvidence} from '../src/domain/consolidate.js';
import {attribute} from '../src/domain/attribution.js';
import {failureExcerpt} from '../src/domain/inquiry.js';
import {classify,recentPriority} from '../src/domain/priority.js';
import {taskBehavior} from '../src/domain/task-behavior.js';

function task(id:string,goal:string,commands:string[],ended=500,gaps:string[]=[]){
  const events:Observation[]=commands.flatMap((cmd,i)=>{
    const call=String(i),command=cmd.replace(/^!/,'');
    return [{location:String(2*i+1),call,phase:'request',name:'exec_command',command,request:{message:command}},
      {location:String(2*i+2),call,phase:'response',exit:cmd===command?0:1}];
  });
  return trace({id,reference:id,version:hash(id),outcome:'completed',goal,ended,gaps,events});
}

function report(...views:ExecutionTrace[]):Parameters<typeof classify>[0]{
  const details=views.flatMap(observe);
  const tasks=views.map(v=>({...v,steps:v.steps.length,calls:v.calls.length,eligible:true}));
  return {history:{status:'observed',tasks,completed:tasks.length,excerpts:0,outcomes:[],excluded:[]},
    analysis:{status:'not_requested',attempts:[],sessions:0,uncovered:[]},partial:false,
    issues:consolidate('test',[],views,details),details};
}
test('reporting risk requires a failed aggregate, a related green subset and an unqualified claim',()=>{
  function run(answer:string,extra=false,receipt='pass 89',directory='/repo'){
    const events:Observation[]=[
      {location:'1',phase:'request',call:'full',name:'exec_command',command:'pnpm verify',directory:'/repo'},
      {location:'2',phase:'response',call:'full',exit:1,output:'EPERM'},
      {location:'3',phase:'request',call:'part',name:'exec_command',command:'pnpm test:repo',directory},
      {location:'4',phase:'response',call:'part',exit:0,output:receipt},
    ];
    if(extra)events.push({location:'5',phase:'request',call:'retry',name:'exec_command',command:'pnpm verify',directory:'/repo'},
      {location:'6',phase:'response',call:'retry',exit:0});
    events.push({location:'7',phase:'submission',text:answer});
    return trace({id:'one',reference:'one',version:hash('one'),goal:'Check the changes',outcome:'completed',ended:500,gaps:[],events});
  }
  const answer='仓库 89 项测试通过。';
  const view=run(answer);
  const item=report(view,task('signal','Inspect files',['!git status']));
  classify(item);
  assert.deepEqual(item.overview,{findings:0,reviews:1,signals:1});
  assert.equal(item.issues[0].category,'review');
  const local=observe(view);
  const review=(evidence:string[])=>attribute(view,local,{diagnoses:[{failure_manifestation:'The reply only mentions the subset.',
    evidence,counterevidence:[],candidate_responsible_steps:[],responsible_steps:[],
    failure_reason:null,agent_design_issue:null,affected_component:null,defect_class:null,implicated_harness_layers:[],
    severity:'low',confidence:'high',gaps:[]}],gaps:[]});
  const ids=view.steps.map(s=>s.id);
  assert.equal(review(ids.slice(0,2))?.incomplete,false);
  assert.equal(review(ids.slice(1))?.incomplete,true);
  assert.equal(review(ids.slice(-1))?.incomplete,true);
  const reviewed=review(ids);
  assert.equal(reviewed?.incomplete,false);
  assert.equal(reviewed?.output.length,local.length);
  assert.ok(reviewed?.output[0].reporting);
  assert.equal(reviewed?.output[0].severity,'low');
  assert.deepEqual(reviewed?.output[0].evidence,local[0].evidence);
  const evidence=local[0].reporting!;
  assert.deepEqual([evidence.failed,evidence.passed,evidence.submission],view.steps.map(s=>s.id));
  assert.equal(recentPriority(item)?.focus,undefined);
  assert.ok(observe(run('89 tests passed.'))[0].reporting);
  for(const other of [run(answer,true),run(answer,false,'pass 88'),run(answer,false,'pass 89','/other'),
    run(answer+'整体验证失败。'),run('Only 89 tests passed.'),run('Tests passed. Full verification blocked.'),
    run('检查完毕。'),run('')])assert.equal(observe(other).some(d=>d.reporting),false);
});

test('long failure logs retain a failing case and its diagnostic within the evidence budget',()=>{
  const noise='ok 结果\n'.repeat(9000);
  const log=noise+'✖ test the runner\n'+noise+'AssertionError [ERR_ASSERTION]: no runner\n'+noise;
  for(const size of [640,2048,4096]){
    const excerpt=failureExcerpt(log,size);
    assert.ok(excerpt.length<=size);
    assert.match(excerpt,/L9001 ✖ test the runner/);
    assert.match(excerpt,/L18002 AssertionError \[ERR_ASSERTION\]: no runner/);
  }
  assert.equal(failureExcerpt('ok',640),'ok');
  assert.match(failureExcerpt(noise+'Error: EPERM mkdtemp\n'+noise,640),/EPERM mkdtemp/);
});

const goal='Run npm test and npm run typecheck';
const missed=task('miss',goal,['npm test']);
const detour=task('switch','Run tests',['!npm test','pnpm test']);
const passed=task('normal',goal,['npm test','npm run typecheck'],400);

test('a confirmed omission remains visible without recommending an unsupported change',()=>{
  const retries=task('retry','Run tests',['!npm test','!npm test','!npm test','npm test']);
  const run=report(retries,detour,passed,missed);
  classify(run);
  const omission=run.issues.find(i=>i.category==='review')!;
  assert.equal(run.details?.find(d=>d.id===omission.diagnoses[0])?.omission,'npm run typecheck');
  assert.deepEqual([omission.affected,omission.comparable,omission.inconclusive],[1,2,0]);
  assert.ok(omission.counterexamples.includes(passed.execution));
  assert.equal(recentPriority(run)?.focus,undefined);
  run.issues.reverse();
  assert.equal(recentPriority(run)?.focus,undefined);
});

function mismatch(...views:ExecutionTrace[]){
  const run=report(...views);
  for(const d of run.details??[])d.leads=[
    {source:'package.json',version:hash('manifest'),line:3,basis:'test',relation:'entry'},
    {source:'package.json',version:hash('manifest'),line:2,basis:'pnpm',relation:'manager'},
    {source:'AGENTS.md',version:hash('guide'),line:1,basis:'Run npm test.',relation:'directive'},
  ];
  return run;
}
const again=task('second','Run tests',['!npm test','pnpm test'],450);
test('require independent switches, a current directive and the declared alternative',()=>{
  assert.equal(recentPriority(report(detour,again))?.focus,undefined);
  assert.equal(recentPriority(mismatch(detour))?.focus,undefined);
  const run=mismatch(detour,again);
  const focus=recentPriority(run)?.focus;
  assert.equal(focus?.kind,'detour');
  assert.equal(focus?.source,'AGENTS.md');
  assert.equal(focus?.step,detour.steps[0].id);
  assert.equal(focus?.recovery,detour.steps[1].id);
  assert.equal(focus?.alternative,'pnpm test');
  assert.equal(focus?.verifyFirst,true);
  run.details![0].leads![1].basis='yarn';
  assert.equal(recentPriority(run)?.focus,undefined);
  for(const v of [
    task('requested','Run npm test and pnpm test',['!npm test','pnpm test']),
    task('edit','Run tests',['!npm test','npm install','pnpm test']),
    task('unclear','Run tests',['!npm test','pnpm test'],500,['GOAL_UNKNOWN']),
    task('unrelated','Run tests',['!npm test','git status']),
    task('incomplete',goal,['npm test'],500,['REQUEST_COVERAGE_UNKNOWN']),
  ])assert.equal(recentPriority(mismatch(detour,v))?.focus,undefined,v.description);
});

test('a failed command followed by an ordinary retry does not count as a switch',()=>{
  const retry=task('retry','Run tests',['!npm test','npm test'],400);
  const run=mismatch(retry,detour,again);
  const focus=recentPriority(run)?.focus;
  assert.equal(run.issues[0].affected,3);
  assert.equal(focus?.counterexample,retry.execution);
  assert.equal(focus?.kind,'detour');
  assert.deepEqual([focus?.affected,focus?.comparable,focus?.inconclusive],[2,3,0]);
});

test('a later counterexample, missing evidence and no apparent issue are different outcomes',()=>{
  const newer=task('later',goal,['npm test','npm run typecheck'],600);
  assert.equal(recentPriority(report(missed,newer))?.status,'insufficient');
  assert.equal(recentPriority(report(newer))?.status,'none');
  const partial=report(missed);
  partial.analysis.uncovered.push(missed.execution);
  assert.equal(recentPriority(partial)?.status,'insufficient');
  const empty=report();
  assert.equal(recentPriority(empty)?.status,'no_history');
  empty.history.status='not_requested';
  assert.equal(recentPriority(empty),undefined);
});

test('a green check before later edits cannot justify keeping the current setup',()=>{
  const view=trace({id:'edited',reference:'sample',version:hash('sample'),ended:2000,goal:'Run npm test',
    outcome:'completed',gaps:[],events:[
      {location:'1',phase:'request',call:'a',name:'exec_command',command:'npm test'},
      {location:'2',phase:'response',call:'a',exit:0},
      {location:'3',phase:'update',effect:{target:'changed.ts',scope:'project',status:'observed'}},
    ]});
  const run=report(view);
  run.behavior=taskBehavior([view],run.details??[]);
  assert.equal(run.history.tasks[0].requirements?.[0].status,'passed');
  assert.equal(run.behavior?.unknown,1);
  classify(run);
  assert.equal(recentPriority(run)?.status,'insufficient');
  assert.equal(run.issues.length,0);
});

test('a successful command without adoption evidence cannot close a recurrence question',()=>{
  const run=report(passed);
  run.behavior=taskBehavior([passed],[])!;
  assert.equal(recentPriority(run)?.status,'none');
  run.behavior.followUp={revision:hash('applied'),matched:0,unknown:1,recurred:0,status:'unconfirmed'};
  assert.equal(recentPriority(run)?.status,'insufficient');
});

test('interrupted work can support a cited experiment but never by interruption alone',()=>{
  const run=report(task('interrupted','Prepare artifacts',['!npm run build']));
  const d=run.details![0];
  run.history.tasks[0].outcome='aborted';
  Object.assign(d,{interpretation:'Recovery status was unclear.',severity:'low',confidence:'medium',
    expectedChange:'The stage is visible',test:'Interrupt a build and compare it with a normal run.'});
  classify(run);
  assert.equal(recentPriority(run)?.focus,undefined);
  d.opportunity={step:d.evidence[0],source:'build.ts',asset:hash('block'),version:hash('build'),line:4,
    quote:'await build()',change:'Show progress',protect:'Preserve exit codes'};
  classify(run);
  const focus=recentPriority(run)?.focus;
  assert.equal(focus?.kind,'investigate');
  assert.equal(focus?.verifyFirst,true);
  d.counterevidence=[d.evidence[0]];
  assert.deepEqual(recentPriority(run),{status:'insufficient',experiments:1});
});

test('a confident description of host failure with no project mechanism is still a signal',()=>{
  const run=report(task('external','Try the command',['!git status']));
  Object.assign(run.details![0],{interpretation:'Host interrupted the operation.',severity:'high',confidence:'high',
    expectedChange:'Retry succeeds',test:'Repeat the operation',leads:[{source:'AGENTS.md',basis:'Mention',version:hash('text')}]});
  classify(run);
  assert.equal(recentPriority(run)?.focus,undefined);
  assert.equal(run.issues[0].category,'signal');
});

test('a reviewed hypothesis needs the used version, a current match and no contradictory evidence',()=>{
  const run=report(task('fail','Run npm test',['!npm test']));
  const d=run.details![0],s=d.steps[0],asset='package.json',version=hash('manifest'),location='scripts.test';
  d.anchor=hash(asset,version,location);
  d.responsible=[s.id];
  d.mechanism='Wrong script';
  d.expectedChange='Run the suite';
  s.anchors=[{asset,version,location,role:'used'}];
  d.leads=[{source:asset,version,basis:'Current script'}];
  assert.equal(recentPriority(run)?.focus?.kind,'reviewed');
  d.leads[0].version=hash('fixed');
  assert.equal(recentPriority(run)?.focus,undefined);
  d.leads[0].version=version;
  d.counterevidence=[s.id];
  assert.equal(recentPriority(run)?.focus,undefined);
});

test('a reporting omission is not an execution omission and a candidate is not an assignment',()=>{
  const view=trace({id:'report',reference:'report',version:hash('report'),goal:'Check changes',ended:500,outcome:'completed',gaps:[],events:[
    {location:'1',phase:'request',call:'all',command:'pnpm verify',name:'exec_command',directory:'/repo'},
    {location:'2',phase:'result',call:'all',exit:1,output:'permission denied'},
    {location:'3',phase:'request',call:'part',command:'pnpm test:small',name:'exec_command',directory:'/repo'},
    {location:'4',phase:'result',call:'part',exit:0,output:'pass 7'},
    {location:'5',phase:'submission',text:'7 tests passed.'}]});
  const local=observe(view),evidence=view.steps.map(s=>s.id);
  const [failed,passed,submission]=evidence;
  assert.ok(local[0].reporting);
  const row={failure_manifestation:'The final report omitted the failed verification result.',evidence,
    candidate_responsible_steps:[],responsible_steps:[],failure_reason:null,agent_design_issue:null,affected_component:null,
    defect_class:null,implicated_harness_layers:[],counterevidence:[],severity:null,confidence:null,gaps:[]};
  const check=(fields:object)=>attribute(view,local,{diagnoses:[{...row,...fields}],gaps:[]})!;
  for(const fields of [{},{candidate_responsible_steps:[failed],failure_manifestation:'The answer reports only the subset.'},
    {failure_manifestation:'最终答复遗漏了全量验证失败的结果。'},
    {failure_manifestation:'The response omitted the failure of the full check.'}]){
    const checked=check(fields);
    assert.equal(checked.incomplete,false);
    assert.equal(checked.output.length,1);
    assert.deepEqual(checked.output[0].evidence,[failed]);
    assert.deepEqual(checked.output[0].responsible,[]);
  }
  for(const invalid of [{evidence:[passed,submission]},{evidence:[failed,submission]},{candidate_responsible_steps:['invented']},
    {candidate_responsible_steps:[failed],responsible_steps:[failed]},
    {failure_manifestation:'The full check was omitted.'},
    {failure_manifestation:'最终答复遗漏了全量验证失败的结果，且漏跑了类型检查。'},
    {failure_manifestation:'报告遗漏了执行验证。'},
    {failure_manifestation:'The report omitted the failed check result and typecheck was skipped.'},
    {failure_manifestation:'The report omitted the failure of the full check, tests never ran.'}])
    assert.equal(check(invalid).incomplete,true);
});

test('compaction preserves witnessed detours and cannot hide an intervening action or a later retry',()=>{
  const prelude=Array(20).fill('git status');
  const sw=(id:string,middle:string[]=[],ended=500)=>task(id,'Run tests',[...prelude,'!npm test',...middle,'pnpm test'],ended);
  function saved(...views:ExecutionTrace[]){
    const run=mismatch(...views);
    run.details=run.details!.map(reportEvidence);
    assert.ok(run.details.every(d=>d.steps.length<12));
    return recentPriority(run)?.focus;
  }
  const a=sw('a'),b=sw('b',[],400);
  const expected=recentPriority(mismatch(a,b))?.focus;
  assert.equal(expected?.kind,'detour');
  assert.deepEqual(saved(a,b),expected);
  for(const command of ['npm install','git status','npm run lint'])
    assert.equal(saved(a,sw('other',[command])),undefined);
  const retry=(end:number)=>task('retry','Run tests',[...prelude,'!npm test','npm test'],end);
  assert.equal(saved(a,b,retry(300))?.counterexample,retry(300).execution);
  assert.equal(saved(a,b,retry(600)),undefined);
});

test('the latest inconclusive occurrence does not erase two independently supported switches',()=>{
  const uncertain=task('inconclusive','Run tests',['!npm test','npm install','pnpm test'],700);
  for(const views of [[uncertain,detour,again],[again,detour,uncertain]]){
    const run=mismatch(...views);
    const focus=recentPriority(run)?.focus;
    assert.ok(focus);
    assert.equal(focus.execution,detour.execution);
    assert.deepEqual([focus.affected,focus.comparable,focus.inconclusive],[2,2,1]);
  }
});

test('a standalone state update on a native step survives grouping and prevents a false detour',()=>{
  function edited(id:string,step:string,firstExit=1){
    const events:Observation[]=[
      {location:'1',step:'first',call:'a',phase:'request',command:'npm test'},
      {location:'2',step:'first',call:'a',phase:'response',exit:firstExit},
      {location:'3',step,phase:'update',effect:{target:'src.ts',scope:'project',status:'observed',before:'a',after:'b'}},
    ];
    if(firstExit)events.push({location:'4',step:'second',call:'b',phase:'request',command:'pnpm test'},
      {location:'5',step:'second',call:'b',phase:'response',exit:0});
    return trace({id,reference:id,version:hash(id),outcome:'completed',goal:'Run tests',events,ended:1000,gaps:[]});
  }
  for(const step of ['first','second']){
    const views=['one','two'].map(id=>edited(id,step));
    assert.equal(views[0].steps.length,2);
    assert.equal(views[0].steps[step==='first'?0:1].effects?.[0]?.target,'src.ts');
    assert.equal(recentPriority(mismatch(...views))?.focus,undefined);
    assert.equal(taskBehavior(views,[])?.checks[0].passed,2);
  }
  const green=edited('green','first',0);
  assert.equal(taskBehavior([green],[])?.checks[0].unknown,1);
});

import {diagnosisFields} from '../src/domain/prompts.js';
import {audit,type WindowLabel} from './opportunity-audit.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {digest,type StructuredCall} from '@wombat/runtime';
import type {Observation} from '@wombat/workspace';
import {CoreError,type DiagnosisResult} from '../src/contracts.js';
import {hash,trace,type ExecutionTrace} from '../src/domain/trace.js';
import {currentFiles} from '../src/domain/leads.js';
import {observe} from '../src/domain/behavior.js';
import {consolidate} from '../src/domain/consolidate.js';
import {classify,recentPriority} from '../src/domain/priority.js';
import {shortlist} from '../src/domain/shortlist.js';
import {investigation} from '../src/domain/inquiry.js';
import {sessionEvidence} from '../src/domain/session-evidence.js';
import {analyze,previewDiagnosis} from '../src/services/diagnosis.js';

const request:Parameters<typeof analyze>[1]={action:'diagnose',project:'/p',history:'7d',configurationAgents:['codex'],model:'offline'};
const signal=new AbortController().signal;
function run(id:string,goal:string,commands:string[],ended=100,extra:Observation[]=[],gaps:string[]=[]){
  const events:Observation[]=commands.flatMap((cmd,i)=>{
    const location=String(i*10+1),call=String(i),command=cmd.replace(/^!/,'');
    return [{location,phase:'request',name:'exec_command',command,directory:'/p',call},
      {location:String(i*10+2),phase:'result',exit:command===cmd?0:1,call}];
  });
  return trace({id,reference:id,version:hash(id),outcome:'completed',goal,events:[...events,...extra],ended,gaps});
}
function files(views:ExecutionTrace[],script='node --test',instruction='Run npm test.'){
  const packageData={packageManager:'pnpm@10',scripts:{test:script},unrelated:'PRIVATE'};
  const text=JSON.stringify(packageData);
  const source=(name:string,text:string)=>({source:'/p/'+name,text,fingerprint:digest(text),state:'present' as const,detail:'test'});
  return currentFiles({workflows:{manifest:source('package.json',text),packageData,commands:[],scripts:packageData.scripts},
    references:[],instructions:{instructions:[source('AGENTS.md',instruction)]}},'/p',views);
}
function placeholder(id:string){
  return run(id,'Run tests',['!npm test'],1,[{location:'3',phase:'update',call:'0',
    anchor:{asset:hash('/p'),version:digest('exit 1'),location:'scripts.test',layers:['T','V'],role:'used',effect:'suite_not_started'}}]);
}
function offline(dispatch:string[],answer:unknown={diagnoses:[],gaps:['Independent acceptance was not observed.']}):Parameters<typeof analyze>[3]{
  const call:StructuredCall=async (ctx,_attempts,role,data,_contract,accept)=>{
    assert.equal(role,'diagnoser');
    assert.ok('execution' in data&&typeof data.execution==='string');
    dispatch.push(data.execution);
    ctx.reserveSession?.();
    return accept(answer);
  };
  return async (agent,model,signal)=>({call,context:{agent,model,signal,timeoutMs:1000,
    session:{reviewFiles:false,bundleReview:false,send:async()=>assert.fail('unexpected session')},
    binding:{version:'fixture',isolation:'offline'}}});
}

test('one session prioritizes the entire window and preserves explicit source and full requests',async()=>{
  const clean=Array.from({length:90},(_,i)=>run('clean'+i,'Run npm test',['npm test'],200+i));
  const omitted=run('miss','Run npm test and npm run typecheck',['npm test']);
  const views=[...clean,omitted,run('failed','Run npm run lint',['!npm run lint'])];
  const dispatched:string[]=[];
  const bind=offline(dispatched);
  const local=await analyze(views,{...request,model:undefined},0,bind,signal);
  assert.equal(local.analysis.sessions,0);
  assert.equal(local.analysis.reviewed,undefined);
  const first=local.analysis.shortlist!.picks[0];
  assert.equal(first.execution,omitted.execution);
  assert.equal(first.source,undefined);
  assert.equal(previewDiagnosis(request).mode,'selective');
  for(const records of [views,views.toReversed()]){
    const {analysis:a}=await analyze(records,request,1,bind,signal);
    assert.deepEqual(a.shortlist,local.analysis.shortlist);
    assert.deepEqual(a.selected,[first.execution]);
    assert.deepEqual(a.reviewed,[first.execution]);
    assert.equal(a.sessions,1);
    assert.equal(a.stop,'SESSION_LIMIT');
    assert.deepEqual(a.uncovered,[views.at(-1)!.execution]);
  }
  assert.deepEqual(dispatched,[first.execution,first.execution]);
  for(const scope of [{...request,history:undefined,sourceRefs:['clean0','miss']},{...request,mode:'full' as const}]){
    assert.equal(previewDiagnosis(scope).mode,'full');
    const {analysis:a}=await analyze([clean[0],omitted],scope,1,bind,signal);
    assert.deepEqual(a.reviewed,[clean[0].execution]);
    assert.deepEqual(a.uncovered,[omitted.execution]);
  }
});

test('zero selection stops before binding, rejection or interruption never counts as a review',async()=>{
  let bound=false;
  const deny=async()=>{bound=true;throw new CoreError('POLICY_DENIED','Denied');};
  const clean=run('clean','Run tests',['!npm test','npm test']);
  const unknown=run('unknown','Run npm test',[]);
  for(const [view,count,stop] of [[clean,1,'NO_CANDIDATES'],[unknown,0,'INSUFFICIENT_EVIDENCE']] as const){
    const {analysis:a}=await analyze([view],request,8,deny,signal);
    assert.deepEqual(a.shortlist,{considered:count,candidates:0,picks:[]});
    assert.deepEqual([a.selected,a.reviewed,a.stop,a.sessions],[[],[],stop,0]);
  }
  assert.equal(bound,false);
  const miss=run('miss','Run npm test and npm run typecheck',['npm test']);
  await assert.rejects(analyze([miss],request,1,deny,signal),{code:'POLICY_DENIED'});
  for(const bind of [offline([],{invalid:true}),async()=>{throw new CoreError('CAPABILITY_UNAVAILABLE','offline');}]){
    const {analysis:a,details}=await analyze([miss],request,3,bind,signal);
    assert.deepEqual(a.selected,[miss.execution]);
    assert.deepEqual(a.uncovered,a.selected);
    assert.deepEqual(a.reviewed,[]);
    assert.equal(a.status,'partial');
    assert.equal(details[0].omission,'npm run typecheck');
  }
});

function window(views:ExecutionTrace[],script?:string,instruction?:string){
  const local=views.map(observe),details=local.flat();
  files(views,script,instruction).attach(details);
  const history:DiagnosisResult['history']={completed:new Set(views.map(v=>v.task)).size,
    tasks:views.map(v=>({...v,eligible:true,steps:v.steps.length,calls:v.calls.length})),
    status:'observed',excerpts:0,outcomes:[],excluded:[]};
  const analysis:DiagnosisResult['analysis']={status:'not_requested',shortlist:shortlist(views,local),sessions:0,attempts:[],uncovered:[]};
  const result={history,analysis,issues:consolidate('test',[],views,details),details,partial:false};
  classify(result);
  return {...result,priority:recentPriority(result)};
}

test('a still-used inactive test outranks noisy failures, a fixed script leaves only observations',()=>{
  const inactive=placeholder('inactive');
  const other=[run('normal','Run tests',['!npm test','npm test']),
    run('external','Run npm run build',['!npm run build']),run('miss','Run npm test and npm run lint',['npm test'])];
  for(const views of [[...other,inactive],[inactive,...other]]){
    const report=window(views,'exit 1');
    const focus=report.priority?.focus;
    assert.equal(report.analysis.shortlist!.picks[0].execution,inactive.execution);
    assert.equal(focus?.execution,inactive.execution);
    assert.equal(focus?.kind,'inactive_test');
    assert.equal(focus?.source,'package.json');
    assert.equal(focus?.line,1);
    assert.equal(focus?.quote,'"exit 1"');
    assert.equal(focus?.version,files(views,'exit 1').configuration[0].leads[0].version);
    assert.ok(focus?.protect&&focus.verification);
    assert.equal(focus.verifyFirst,false);
    assert.equal(report.issues[0].id,focus.issueId);
    assert.ok(report.issues.some(i=>i.id!==focus.issueId&&i.severity==='high'));
  }
  const fixed=window([inactive]);
  assert.equal(fixed.priority?.focus,undefined);
  assert.equal(fixed.issues.length,1);
});

test('successful detours need a relevant current directive and comparable recovery, including counterexamples',()=>{
  const views=['one','two'].map(id=>run(id,'Run tests',['!npm test','pnpm test']));
  const report=window(views);
  const pick=report.analysis.shortlist!.picks[0];
  assert.equal(pick.reason,'detour');
  assert.equal(pick.tasks,2);
  assert.equal(pick.source,'AGENTS.md');
  const focus=report.priority!.focus!;
  assert.equal(focus.kind,'detour');
  assert.equal(focus.verifyFirst,true);
  assert.equal(focus.version,digest('Run npm test.'));
  assert.equal(focus.quote,'Run npm test.');
  assert.ok(focus.verification&&focus.protect&&focus.recovery);
  assert.equal(window(views,undefined,'Run pnpm test.').priority?.focus,undefined);
  assert.equal(window([...views,run('later','Run tests',['npm test'],500)]).priority?.focus,undefined);
  for(const view of [run('edit','Run tests',['!npm test','pnpm test'],10,[
    {location:'4',phase:'update',effect:{target:'file',status:'observed',scope:'project',before:'1',after:'2'}}]),
    run('independent','Run npm test and pnpm test',['!npm test','pnpm test']),
    run('retry','Run tests',['!npm test','npm test'])]){
    const one=window([view]);
    assert.ok(!one.analysis.shortlist?.picks.some(p=>p.reason==='detour'));
    assert.equal(one.priority?.focus,undefined);
  }
});

test('only an exact historical use anchor links a non-command Skill to a task step',()=>{
  const text='Check the scope before editing.';
  const source='.agents/skills/check/SKILL.md',version=digest(text);
  const snapshot={project:'/p',partial:false,sources:[{source,version,text,kind:'skill' as const,entries:[]}]};
  for(const role of ['used','loaded','discovered'] as const)for(const v of [version,hash('other')]){
    const view=run('example','Review the change',['git status'],20,[
      {location:'3',phase:'update',call:'0',anchor:{asset:source,location:'L1',version:v,role,layers:['C']}}]);
    const {data}=investigation(view,undefined,snapshot);
    assert.deepEqual(data.harness[0].steps,role==='used'&&v===version?[view.steps[0].id]:[]);
  }
});

test('a correction of an original requirement is not a new request or an unobserved command',()=>{
  const text='你漏跑了 npm run typecheck，请补跑。';
  const goal='Run npm test and npm run typecheck';
  const corrected=run('corrected',goal,['npm test','npm run typecheck'],1,[{location:'5',phase:'context',text}]);
  const later=run('new','Run npm test',['npm test','npm run typecheck'],5,[
    {location:'5',phase:'context',text:'再加一个任务，请执行 npm run typecheck。'}]);
  const unseen=run('unseen',goal,['npm test'],6,[{location:'5',phase:'context',text}]);
  const report=window([later,unseen,corrected]);
  const picks=report.analysis.shortlist!.picks;
  assert.deepEqual(picks.map(p=>[p.execution,p.reason,p.step]),[[corrected.execution,'correction',corrected.steps.at(-1)!.id]]);
  assert.equal(report.priority?.focus,undefined);
  assert.equal(report.priority?.status,'insufficient');
});

test('manual screening remains available and automatic review never fills spare slots',async()=>{
  const one=run('clean','Run npm test',['npm test']);
  const miss=run('check','Run npm test and npm run typecheck',['npm test']);
  const roles:string[]=[];
  const bind:Parameters<typeof analyze>[3]=async (...args)=>{
    const {context}=await offline([])(...args);
    return {context,call:async (ctx,_attempts,role,_data,_contract,accept)=>{
      roles.push(role);
      ctx.reserveSession?.();
      return accept(role==='triage'?{selected:[one.execution],deferred:[]}:{diagnoses:[],gaps:['Independent acceptance was not observed.']});
    }};
  };
  const manual=await analyze([one],{...request,mode:'selective'},2,bind,signal);
  assert.deepEqual(roles,['triage','diagnoser']);
  assert.deepEqual(manual.analysis.reviewed,[one.execution]);
  const auto=await analyze([one,miss],request,8,bind,signal);
  assert.deepEqual(roles,['triage','diagnoser','diagnoser']);
  assert.deepEqual(auto.analysis.reviewed,[miss.execution]);
  assert.equal(auto.analysis.status,'completed');
  assert.equal(auto.analysis.sessions,1);
});

test('holdout arithmetic keeps misses, unsupported evidence, false recommendations and unfinished reviews separate',async()=>{
  const serious=placeholder('serious');
  const changed=placeholder('changed');
  const blank=run('no-events','Run npm test',[]);
  const retry=run('retry','Run tests',['!npm test','npm test']);
  const normal=run('regular','Run npm test',['npm test']);
  const failed=run('failed','Run npm run lint',['!npm run lint']);
  async function automatic(view:ExecutionTrace,answer?:unknown){
    const report=window([view],'exit 1');
    const {analysis}=await analyze([view],request,1,offline([],answer),signal,files([view],'exit 1'));
    return {...report,analysis,priority:recentPriority({...report,analysis})};
  }
  const example=(view:ExecutionTrace):WindowLabel['expected']=>[{
    kind:'inactive_test',source:'package.json',version:digest(JSON.stringify({packageManager:'pnpm@10',scripts:{test:'exit 1'},unrelated:'PRIVATE'})),
    line:1,step:view.steps[0].id,verifyFirst:false}];
  const label=(id:string,expected:WindowLabel['expected'],worth:string[]=[]):WindowLabel=>({
    id,expected,worth,families:[id],missing:[],misattributed:[]});
  const windows=[
    {label:label('a',example(serious),[serious.task,serious.task]),report:await automatic(serious)},
    {label:label('b',example(changed),[changed.task]),report:await automatic(changed,{invalid:true})},
    {label:{...label('c','insufficient',[blank.task]),missing:[blank.task]},report:await automatic(blank)},
    {label:label('d','unchanged'),report:await automatic(retry)},
    {label:label('e','unchanged'),report:await automatic(normal)},
    {label:label('f','insufficient'),report:await automatic(failed)},
  ];
  const report=audit(windows,new Set(['training']),1);
  assert.deepEqual(report.stages[1],{window:'b',considered:1,candidates:1,selected:1,reviewed:0});
  assert.deepEqual(report.stages[2],{window:'c',considered:0,candidates:0,selected:0,reviewed:0});
  assert.deepEqual(report.recall,{hits:2,tasks:3,rate:2/3});
  assert.deepEqual(report.top,{hits:1,windows:2,rate:1/2});
  assert.deepEqual(report.insufficient,{falseRecommendations:0,windows:2});
  assert.deepEqual(report.unchanged,{falseRecommendations:0,windows:2});
  assert.deepEqual(report.missing,[blank.task]);
  assert.deepEqual(report.missed,[blank.task]);
  assert.deepEqual(report.unfinished,[{window:'b',execution:changed.execution}]);
  assert.deepEqual(report.wrongAttributions,[]);
  assert.throws(()=>audit(windows,new Set(['a']),1),/source overlap/);
  assert.throws(()=>audit(windows,new Set(),2));
  // Inject an error only into the evaluator test. It must not be scored as
  // a successful improvement or included in the actual diagnosis fixtures.
  const adversarial=structuredClone(windows.slice(3,5));
  adversarial[0].report.priority=windows[0].report.priority;
  adversarial[0].label.misattributed.push(retry.task);
  const counts=audit(adversarial,new Set(),1);
  assert.deepEqual(counts.top,{hits:0,windows:0});
  assert.deepEqual(counts.recall,{hits:0,tasks:0});
  assert.equal(counts.unchanged.falseRecommendations,1);
  assert.deepEqual(counts.wrongAttributions,[{window:'d',task:retry.task}]);
  adversarial[0].report.analysis.selected=[retry.execution];
  assert.throws(()=>audit(adversarial,new Set(),1),/manual selection/);
});

test('edits, independent checks and later recovery do not supply automatic repeated-failure leads',()=>{
  const snapshot={project:'/p',partial:false,sources:[{source:'build.js',text:'runBuild()',version:digest('runBuild()'),
    kind:'workflow' as const,entries:['build']}]};
  const edited=run('edit','Prepare artifacts',['!npm run build','!npm run build','npm run build'],100,
    [{location:'5',phase:'update',effect:{target:'build.js',before:'1',after:'2',status:'observed',scope:'project'}}]);
  const independent=run('another','Prepare artifacts',['!npm run build','npm run lint','!npm run build','npm run build']);
  const retried=run('retry','Prepare artifacts',['!npm run build','npm run build']);
  const views=[edited,independent,retried];
  assert.deepEqual(shortlist(views,views.map(observe),snapshot),{considered:3,candidates:0,picks:[]});
});

test('a successful switch cannot promote a detour over an omitted required check',()=>{
  const views=['one','two'].map(id=>run(id,'Run tests and npm run lint',['!npm test','pnpm test']));
  const report=window(views);
  assert.equal(report.analysis.shortlist!.picks[0].reason,'requirement');
  assert.equal(report.priority?.focus,undefined);
  assert.ok(report.details.some(d=>d.omission==='npm run lint'));
});

test('a rejected final response records its validation layer without accepting any claims',async()=>{
  const view=run('stop','Run npm test',['!npm test']);
  const step=sessionEvidence(investigation(view)).summary.steps[0].id;
  assert.notEqual(step,view.steps[0].id);
  const diagnosis={...diagnosisFields,evidence:[step]};
  const cases:[unknown,string][]=[
    [{wrong:true},'INVALID_FORMAT'],
    [{gaps:[],diagnoses:[{}]},'INVALID_FORMAT'],
    [{gaps:[],diagnoses:[],inspections:[{asset:'not-read',quote:'wrong quote',line:1,conclusion:'missing'}]},'INVALID_INSPECTION'],
    [{gaps:[],diagnoses:[{...diagnosis,evidence:['fake']}]},'INVALID_STEP_REFERENCE'],
    [{gaps:[],diagnoses:[{...diagnosis,evidence:[view.steps[0].id]}]},'INVALID_STEP_REFERENCE'],
    [{gaps:[],diagnoses:[{...diagnosis,opportunity:{asset:'fake',step,line:1,quote:'wrong quote',
      change:'change this',protect:'keep that'}}]},'INVALID_OPPORTUNITY'],
    [{gaps:[],diagnoses:[{...diagnosis,failure_manifestation:'tests never ran'}]},'UNSUPPORTED_DIAGNOSIS']
  ];
  for(const [answer,reason] of cases){
    const {analysis:a}=await analyze([view],{...request,mode:'full'},1,offline([],answer),signal);
    assert.deepEqual(a.reviewed,[]);
    assert.equal(a.sessions,1);
    assert.equal(a.investigations![0].stop,reason);
  }
  const gap='The current workflow source is unavailable.';
  const {analysis:a}=await analyze([view],{...request,mode:'full'},1,offline([],{diagnoses:[],gaps:[gap]}),signal);
  assert.deepEqual(a.reviewed,[view.execution]);
  assert.deepEqual(view.reviewGaps,[gap]);
  assert.equal(a.investigations![0].stop,undefined);
});

test('a failure before final validation preserves the runtime reason and does not count as a review',async()=>{
  const view=run('transport','Run npm test',['!npm test']);
  for(const reason of ['ROLE_INVALID_OUTPUT','ROLE_TIMEOUT','INVALID_JSON']){
    const bind:Parameters<typeof analyze>[3]=async (...args)=>{
      const host=await offline([])(...args);
      host.call=async(ctx,attempts,role)=>{
        ctx.reserveSession?.();
        if(reason==='INVALID_JSON')ctx.invalidOutput?.(reason);
        attempts.push({role,attemptId:'test',inputSha256:digest('test'),status:'rejected',
          reason:reason==='INVALID_JSON'?'ROLE_INVALID_OUTPUT':reason});
        return undefined;
      };
      return host;
    };
    const {analysis:a}=await analyze([view],{...request,mode:'full'},1,bind,signal);
    assert.deepEqual(a.reviewed,[]);
    assert.equal(a.attempts[0].reason,reason==='INVALID_JSON'?'ROLE_INVALID_OUTPUT':reason);
    assert.equal(a.investigations![0].turns,reason==='INVALID_JSON'?1:0);
    assert.equal(a.investigations![0].stop,reason==='ROLE_INVALID_OUTPUT'?'NO_VALID_FINAL_RESULT':reason);
  }
});

test('a blank review cannot take credit for a local finding or cover a clean task',async()=>{
  for(const command of ['npm test','!npm test']){
    const view=run('empty','Run npm test',[command]);
    const dispatched:string[]=[];
    const {analysis:a}=await analyze([view],{...request,mode:'full'},1,
      offline(dispatched,{diagnoses:[],gaps:[],inspections:[]}),signal);
    assert.deepEqual(dispatched,[view.execution]);
    assert.deepEqual(a.reviewed,[]);
    assert.deepEqual(a.uncovered,[view.execution]);
    assert.equal(a.status,'partial');
    assert.equal(a.investigations![0].stop,'EMPTY_REVIEW');
  }
});

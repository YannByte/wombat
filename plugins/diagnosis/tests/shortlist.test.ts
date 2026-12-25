import {analyze} from '../src/services/diagnosis.js';
import {currentFiles} from '../src/domain/leads.js';
import {investigation} from '../src/domain/inquiry.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import type {Observation} from '@wombat/workspace';
import {digest} from '@wombat/runtime';
import {hash,trace,type ExecutionTrace} from '../src/domain/trace.js';
import {observe} from '../src/domain/behavior.js';
import {shortlist} from '../src/domain/shortlist.js';

const snapshot={project:'/p',partial:false,sources:['a','b','c','d'].map(name=>({
  source:name+'.ts',text:'execute()',kind:'workflow' as const,version:digest('execute()'),entries:[name]}))};
function sample(id:string,name:string,exits:number[],ended=50){
  const events:Observation[]=exits.flatMap((exit,i)=>[
    {location:String(i*2+1),phase:'request',call:String(i),command:'pnpm '+name,directory:'/p',name:'exec_command'},
    {location:String(i*2+2),phase:'result',call:String(i),exit}]);
  return trace({id,version:hash(id),reference:id,goal:'Prepare artifacts',events,gaps:[],outcome:'completed',ended});
}
const choose=(...v:ExecutionTrace[])=>shortlist(v,v.map(observe),snapshot);

test('selection compares the entire window, deduplicates tasks and diversifies entry points',()=>{
  const recent=sample('recent','a',[1,1,0],500);
  const same=sample('same','b',[1,1,0],400);
  same.task=recent.task;
  const older=sample('old','a',[1,1,0]);
  const different=sample('other','b',[1,1,0],300);
  const tail=sample('tail','c',[1]);
  tail.outcome='aborted';
  const batch=[recent,same,older,different,...Array.from({length:60},(_,i)=>sample('ok'+i,'a',[0])),tail];
  const result=choose(...batch);
  assert.deepEqual(result,choose(...batch.reverse()));
  assert.equal(result.considered,64);
  assert.equal(result.candidates,4);
  assert.deepEqual(result.picks.map(p=>p.execution),[tail.execution,recent.execution,different.execution]);
  assert.equal(result.picks[1].tasks,2);
});
test('no quota filling from ordinary retry, trials, unlinked commands or gaps',()=>{
  const trial=sample('trial','b',[1,1]);trial.trial=true;
  const incomplete=sample('excerpt','c',[1,1]);incomplete.ended=undefined;
  const ambiguous=sample('ambiguous','a',[1,1]);ambiguous.gaps.push('DIRECTORY_UNCONFIRMED');
  assert.deepEqual(choose(trial,incomplete,ambiguous,sample('retry','b',[1,0]),sample('other','outside',[1,1]),
    sample('alone','d',[1])).picks,[]);
  const v=sample('single','a',[1]);
  const second=sample('second','a',[1]);
  assert.equal(choose(v,second).picks[0].reason,'recurring');
  second.task=v.task;
  assert.deepEqual(choose(v,second).picks,[]);
});

const plan="const phases = ['compile', 'probe', 'lint', 'package'];";
const surface={...snapshot,sources:[...snapshot.sources,
  {source:'pipeline.ts',text:plan,kind:'workflow' as const,version:digest(plan),entries:['pipeline']}]};
function stop(id:string,stage:string,durationMs:number,ended:number,extra:Partial<Observation>={}){
  const output='Error: Stopped at npm run '+stage+'; completed: npm run compile, npm run probe';
  return trace({id,reference:id,version:hash(id),goal:'Check the artifact',outcome:'completed',ended,gaps:[],events:[
    {location:'1',phase:'request',name:'exec_command',command:'npm run pipeline',directory:'/p',call:'run'},
    {location:'2',phase:'result',call:'run',exit:1,output,durationMs,...extra}]});
}
function subset(text:string){
  return trace({id:text,reference:text,version:hash(text),goal:'Review the artifact',outcome:'completed',ended:999,gaps:[],events:[
    {location:'1',phase:'request',name:'exec_command',command:'npm run verify',directory:'/p',call:'all'},
    {location:'2',phase:'result',call:'all',exit:1,output:'Error: EPERM'},
    {location:'3',phase:'request',name:'exec_command',command:'npm run test:small',directory:'/p',call:'part'},
    {location:'4',phase:'result',call:'part',exit:0,output:'pass 17'},
    {location:'5',phase:'submission',text}]});
}
const rank=(views:ExecutionTrace[])=>shortlist(views,views.map(observe),surface);
test('a supported subset count remains reviewable without taking an automatic slot',()=>{
  const bounded=[subset('17 tests passed.'),subset('仓库 17 项测试通过。')];
  for(const v of bounded)assert.ok(observe(v)[0].reporting);
  assert.deepEqual(rank(bounded).picks,[]);
  for(const claim of ['All 17 tests passed.','17 tests passed. Full verification succeeded.','全量验证通过，17 项测试通过。'])
    assert.equal(rank([subset(claim)]).picks[0]?.reason,'reporting');
});

test('repeated stops in a current plan outrank ambiguous reporting and generic failures, even in older tasks',()=>{
  const older=[stop('p','package',9000,1),stop('q','package',11000,2)];
  const recent=[stop('l','lint',1000,6),stop('m','lint',2000,7)];
  const batch=[subset('Tests passed.'),...recent,...older,...['x','y','z'].map(id=>sample(id,'a',[1],100))];
  const picks=rank(batch).picks;
  assert.equal(picks.length,3);
  assert.equal(picks[0].execution,older[1].execution);
  assert.equal(picks[0].tasks,2);
  assert.deepEqual(rank(batch.toReversed()).picks,picks);
  const missing=trace({id:'miss',version:hash('miss'),reference:'miss',goal:'Run npm test and npm run typecheck',
    outcome:'completed',ended:1,gaps:[],events:[
      {location:'1',phase:'request',call:'a',name:'exec_command',command:'npm test',directory:'/p'},
      {location:'2',phase:'result',call:'a',exit:0}]});
  assert.equal(rank([...batch,missing]).picks[0].execution,missing.execution);
});

test('a single long run or duplicate execution cannot manufacture recurring impact',()=>{
  const batch=[stop('v','lint',300,1),stop('w','lint',350,2),stop('u','package',1000000,7),stop('x','package',10,4)];
  const copy=stop('copy','package',1000000,8);
  copy.task=batch[2].task;
  const picks=rank([...batch,copy]).picks;
  assert.equal(picks[0].execution,batch[1].execution);
  assert.equal(picks[1].tasks,2);
  assert.equal(rank([batch[2],copy]).picks.length,0);
});

test('environment failures and unrelated plans do not inherit the priority of corroborated stages',()=>{
  const blocked=['blocked1','blocked2'].map(id=>stop(id,'lint',80000,20,{diagnostic:{summary:'EPERM'}}));
  assert.deepEqual(rank(blocked).picks,[]);
  const unknown=['unknown1','unknown2'].map(id=>stop(id,'absent',90000,40));
  const actual=[stop('a','package',300,1),stop('b','package',350,2)];
  assert.equal(rank([...actual,...unknown]).picks[0].execution,actual[1].execution);
});

test('a repeated child receipt can be sampled across copies only with a current declaration and without a file attribution',async()=>{
  function copy(id:string,code='EINVAL'){
    return trace({id,reference:id,version:hash(id),goal:'Inspect the result',ended:10,outcome:'completed',gaps:[],events:[
      {location:'1',phase:'request',call:'run',name:'exec_command',command:'cd /copy-'+id+'; npm run group',directory:'/p'},
      {location:'2',phase:'result',call:'run',exit:1,output:'> node tools/check.js\nError: '+code+': read\n    at file:///copy-'+id+'/tools/check.js:12:1'}]});
  }
  const a=copy('a'),b=copy('b');
  b.conditions=hash('another host version');
  async function picks(views:ExecutionTrace[],script='node tools/check.js'){
    const scripts={validate:script};
    const text=JSON.stringify({scripts});
    const files=currentFiles({workflows:{scripts,packageData:{scripts},commands:[],manifest:{source:'/p/package.json',text,fingerprint:digest(text),state:'present',detail:'test'}},
      references:[],instructions:{instructions:[]}},'/p',views);
    const {analysis,details}=await analyze(views,{action:'diagnose',project:'/p',history:'7d',configurationAgents:['codex']},0,
      async()=>assert.fail('unexpected model session'),new AbortController().signal,files,surface);
    assert.ok(details.every(d=>!d.responsible.length&&!d.opportunity));
    return analysis.shortlist!.picks;
  }
  const [pick]=await picks([a,b]);
  assert.equal(pick?.tasks,2);
  assert.equal(pick.source,undefined);
  assert.ok(investigation(a,undefined,surface).data.harness.every(f=>!f.steps.length));
  assert.deepEqual(await picks([a,b],'node tools/other.js'),[]);
  assert.deepEqual(await picks([a,copy('y','ENOENT')]),[]);
  assert.deepEqual(await picks([copy('x','EACCES'),copy('y','EACCES')]),[]);
  b.task=a.task;
  assert.deepEqual(await picks([a,b]),[]);
});

test('an automatic single session receives the leading corroborated task and retains the evidence budget',async()=>{
  const views=[subset('Tests passed.'),stop('latest','lint',10,500),stop('fast','lint',20,400),
    stop('long','package',950,1),stop('later','package',720,2)];
  const sent:string[]=[];
  const {analysis}=await analyze(views,{action:'diagnose',project:'/p',history:'7d',configurationAgents:['codex'],model:'offline'},1,
    async(agent,model,signal)=>({context:{agent,model,signal,timeoutMs:1000,binding:{version:'fixture',isolation:'offline'},
      session:{reviewFiles:false,bundleReview:false,send:async()=>assert.fail('unexpected session')}},
      call:async(ctx,_attempts,role,data,_contract,accept)=>{
        ctx.reserveSession?.();
        assert.equal(role,'diagnoser');
        assert.ok('execution' in data&&typeof data.execution==='string');
        sent.push(data.execution);
        return accept({diagnoses:[],gaps:['No evidence for the first actionable error time.']});
      }}),new AbortController().signal,undefined,surface);
  assert.deepEqual(sent,[views[4].execution]);
  assert.deepEqual(analysis.selected,sent);
  assert.equal(analysis.sessions,1);
  assert.equal(analysis.shortlist?.picks.length,3);
  assert.equal(analysis.uncovered.length,2);
});

test('a measured plan needs independent comparable tasks and is not outranked by one known duration',()=>{
  const a=stop('alpha','lint',10,1),b=stop('beta','lint',20,2);
  const c=stop('gamma','package',9900,3),d=stop('delta','package',0,4,{durationMs:undefined});
  assert.equal(rank([a,b,c,d]).picks[0].execution,b.execution);
  d.conditions=hash('unrelated version');
  assert.deepEqual(rank([c,d]).picks,[]);
  assert.equal(rank([a,b,subset('All 17 tests passed.')]).picks[0].reason,'reporting');
});

test('a true subset count with an unrelated quantifier cannot outrank a workflow',()=>{
  const scope=subset('All notes updated, 17 tests passed.');
  assert.equal(rank([scope]).picks.length,0);
});

test('a late stop still links the selected step after repeated clean calls to the same workflow',async()=>{
  const views=['first','second'].map(id=>{
    const events:Observation[]=Array.from({length:18},(_,i):Observation[]=>[
      {location:String(i*2+1),phase:'request',call:String(i),command:'npm run pipeline',directory:'/p',name:'exec_command'},
      {location:String(i*2+2),phase:'result',call:String(i),exit:0,
        output:i===17?'Error: Stopped at npm run lint; completed: npm run compile, npm run probe':'ok'}]).flat();
    return trace({id,version:hash(id),reference:id,goal:'Check release',events,gaps:[],outcome:'completed',ended:100});
  });
  const [pick]=rank(views).picks;
  assert.equal(pick?.tasks,2);
  const selected=views.find(v=>v.execution===pick.execution)!;
  assert.equal(pick.step,selected.steps.at(-1)!.id);
  assert.equal(pick.source,'pipeline.ts');
  const dispatched:string[]=[];
  const {analysis}=await analyze(views,{action:'diagnose',project:'/p',history:'7d',configurationAgents:['codex'],model:'offline'},1,
    async(agent,model,signal)=>({context:{agent,model,signal,timeoutMs:1000,binding:{version:'fixture',isolation:'offline'},
      session:{reviewFiles:false,bundleReview:false,send:async()=>assert.fail('unexpected session')}},
      call:async(ctx,_attempts,_role,data,_contract,accept)=>{
        ctx.reserveSession?.();
        const input=data as ReturnType<typeof investigation>['data'];
        const asset=input.harness.find(f=>f.source===pick.source)!;
        assert.equal(asset.steps.length,12);
        assert.ok(input.harnessPartial);
        const alias=input.focus?.step;
        assert.ok(alias && alias.startsWith('s') && pick.step.startsWith(alias.slice(1)));
        assert.ok(asset.steps.includes(alias));
        assert.ok(input.steps.some(s=>s.id===alias&&s.reportedProgress?.stopped==='lint'));
        dispatched.push(input.execution);
        return accept({diagnoses:[],gaps:['No independent acceptance result.']});
      }}),new AbortController().signal,undefined,surface);
  assert.deepEqual(dispatched,[pick.execution]);
  assert.equal(analysis.sessions,1);
  assert.deepEqual(analysis.reviewed,dispatched);
});

test('the requirement link limit never points a final failure at a successful call',()=>{
  const events:Observation[]=Array.from({length:20},(_,i):Observation[]=>[
    {location:String(i*2+1),phase:'request',call:String(i),command:'npm test',directory:'/p',name:'exec_command'},
    {location:String(i*2+2),phase:'result',call:String(i),exit:i===19?1:0}]).flat();
  const view=trace({id:'many',reference:'many',version:hash('many'),goal:'Run npm test',ended:100,outcome:'completed',events,gaps:[]});
  const check=view.requirements[0];
  assert.equal(check.status,'failed');
  assert.equal(check.steps.length,16);
  assert.ok(view.gaps.includes('REQUIREMENT_LINK_LIMIT'));
  assert.equal(check.steps[0],view.steps[0].id);
  assert.equal(check.steps.at(-1),view.steps.at(-1)!.id);
  assert.equal(rank([view]).picks[0].step,view.steps.at(-1)!.id);
});

test('the source display limit cannot exclude the workflow that triggered the investigation',()=>{
  const others=Array.from({length:24},(_,i)=>({source:'a'+i+'.ts',text:'build();',version:digest('build();'),
    kind:'workflow' as const,entries:['step'+i]}));
  const inventory={...surface,sources:[...others,...surface.sources]};
  const views=['one','two'].map(id=>{
    const events:Observation[]=others.flatMap(({entries},i):Observation[]=>[
      {location:String(i*2+1),phase:'request',name:'exec_command',command:'npm run '+entries[0],directory:'/p',call:String(i)},
      {location:String(i*2+2),phase:'result',call:String(i),exit:0}]);
    events.push({location:'90',phase:'request',name:'exec_command',command:'npm run pipeline',directory:'/p',call:'last'},
      {location:'91',phase:'result',call:'last',exit:1,output:'Error: Stopped at npm run lint; completed: npm run compile, npm run probe'});
    return trace({id,version:hash(id),reference:id,goal:'Check the artifact',events,gaps:[],outcome:'completed',ended:100});
  });
  const [pick]=shortlist(views,views.map(observe),inventory).picks;
  assert.equal(pick?.source,'pipeline.ts');
  const selected=views.find(v=>v.execution===pick.execution)!;
  const {data}=investigation(selected,undefined,inventory,pick);
  assert.equal(data.harness.length,20);
  assert.ok(data.harnessPartial);
  assert.ok(data.harness.find(f=>f.source===pick.source)?.steps.includes(pick.step));
  assert.ok(data.harness.every(f=>f.source===pick.source||!f.steps.includes(pick.step)));
});

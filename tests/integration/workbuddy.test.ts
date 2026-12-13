import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configurations, digest, makePlan, rescorePlan, sha, split } from '../../benchmarks/workbuddy/plan.ts';
import { mounts, verify, type Adapter, type Request } from '../../benchmarks/workbuddy/docker.ts';
import { pairKey, recordUnavailable, runPair } from '../../benchmarks/workbuddy/run.ts';
import { report } from '../../benchmarks/workbuddy/report.ts';

const options = {agent:'codex',model:'model-x',effort:'medium'};
const tasks = Array.from({length:50},(_,i)=>({id:'task'+i,category:i<9?'alpha':i<33?'beta':'gamma'}));
const env = {image:'fixture',network:'private',codex:'codex-cli 1.0.0'};
function fixture(t:import('node:test').TestContext) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(),'workbuddy-test-')));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const plan = makePlan(tasks,configurations(options)[0],'smoke',env);
  const key = pairKey(plan,'first',plan.orders[0].tasks[0].id);
  const pair = (adapter:Adapter,signal = new AbortController().signal) =>
    runPair(plan,path.join(dir,key),key,'Produce a short report',adapter,signal);
  return {dir,plan,key,pair};
}

test('independent executor matrix and stratified, disjoint Office repeats', t=>{
  const {dir} = fixture(t);
  const config = path.join(dir,'profiles.yaml');
  writeFileSync(config,'executor: {agent: codex, model: a, effort: low}\nimprover: {agent: codex, model: b, effort: high}\njudge: {profile: workbuddy}\n');
  const groups = configurations({...options,config,effort:'low,medium'});
  assert.deepEqual(groups.map(g=>g.executor.effort),['low','medium']);
  assert.deepEqual(groups[1].executor,options);
  assert.deepEqual(groups[1].improver,{agent:'codex',model:'b',effort:'high'});
  assert.throws(()=>configurations({...options,effort:'auto'}));
  assert.throws(()=>configurations({model:'a',agent:'codex'}));
  const {development,holdout,smoke} = split(tasks,'seed');
  assert.equal(holdout.length,25);
  assert.equal(new Set([...development,...holdout]).size,50);
  assert.equal(new Set(smoke.map(t=>t.category)).size,3);
  assert.deepEqual(split([...tasks].reverse(),'seed').development,development);
  const plan = makePlan(tasks,groups[0],'holdout',env);
  assert.equal(plan.estimates.pairs,75);
  assert.notDeepEqual(plan.orders[0].tasks,plan.orders[1].tasks);
  assert.notEqual(pairKey(plan,'first','a'),pairKey({...plan,...groups[1]},'first','a'));
  assert.notEqual(pairKey(plan,'first','a'),pairKey(plan,'second','a'));
});

test('Fast is bound to both Codex roles and rejects a missing or downgraded receipt',()=>{
  const [fast] = configurations({...options,speed:'fast','improver-model':'strong'});
  assert.throws(()=>configurations({...options,speed:'auto'}),/speed/);
  assert.deepEqual(configurations({...options,speed:'fast',improver:'current'})[0].improver,{agent:'current'});
  assert.notEqual(digest(fast),digest(configurations({...options,'improver-model':'strong'})[0]));
  assert.equal(fast.improver.agent,'codex');
  for (const profile of [fast.executor,fast.improver]) {
    assert.equal(profile.serviceTier,'priority');
    const observed={model:profile.model,effort:profile.effort,source:'codex.thread/start'};
    assert.throws(()=>verify(profile,{observed}),/unconfirmed/);
    assert.throws(()=>verify(profile,{observed:{...observed,serviceTier:'standard'}}),/mismatch/);
    verify(profile,{observed:{...observed,serviceTier:'priority'}});
  }
});

test('executor sees only public data, isolated reviewers see no task files, judge has no model',()=>{
  const args = (role:Request['action'])=>mounts('/data','alpha',role).join(' ');
  assert.match(args('execute'),/workspace.tar.gz/);
  assert.doesNotMatch(args('execute'),/tests|shared/);
  assert.doesNotMatch(args('advise'),/\/data\//);
  assert.match(args('judge'),/\/tests/);
  assert.throws(()=>verify(configurations(options)[0].executor,{}),/unconfirmed/);
});

const originalReport=Buffer.from('missing').toString('base64');
const fixedReport=Buffer.from('complete').toString('base64');
const respond:Adapter = async request=>{
  if (request.action === 'judge') return {score:request.files.report === originalReport ? 0 : 1};
  assert.equal(request.profile.agent,'codex');
  const common = {observed:{...request.profile,source:'codex.thread/start'},tokens:10};
  if (request.action === 'execute') {
    const improved = request.harness.includes('Check facts.');
    return {...common,text:improved?'complete':'missing',loaded:request.harness ? sha(request.harness) : 'absent',files:{report:improved?fixedReport:originalReport}};
  }
  assert.equal(request.action,'advise');
  const {role,data,attemptId} = JSON.parse(request.prompt);
  if (role === 'grader') {
    const index=JSON.parse(Buffer.from(request.evidence!['trial-index.json'],'base64').toString());
    const output=index.documents.find((doc:{kind:string;bytes:number})=>doc.kind==='output' && doc.bytes);
    const quote=output ? Buffer.from(request.evidence![output.file],'base64').toString().split('\n')[0] : 'missing';
    const rows=grade(data.checks[0].text==='missing'?'fail':'pass',quote);
    if (data.checks[1]?.preserve) Object.assign(rows[1],{beforeQuote:'missing'});
    return {...common,text:JSON.stringify({attemptId,result:rows})};
  }
  assert.equal(role,'proposer');
  return {...common,text:JSON.stringify({attemptId,result:{content:'Check facts.\n',hypothesis:'Fewer gaps',
    scope:'Reports',counterexample:'Drafts',evidence:'quality'}})};
};

test('Wombat selects a revision before scoring, resumes only missing grades and preserves zero',async t=>{
  const {dir,plan,pair,key} = fixture(t);
  const calls:string[] = [];
  const state = await pair(async (req,signal)=>{
    calls.push(req.action);
    if (req.action==='judge' && req.files.report===fixedReport) return {};
    return respond(req,signal);
  });
  assert.deepEqual(calls,['execute','advise','advise','execute','advise','judge','judge']);
  assert.equal(state.failure,'unscored');
  const first = report(plan,dir);
  assert.equal(first.rows[0].baseline,0);
  assert.equal(first.summary.paired,0);
  assert.equal(first.summary.meanDelta,null);
  await pair(async (req,signal)=>{calls.push(req.action);return respond(req,signal);});
  assert.deepEqual(calls.slice(7),['judge']);
  const final = report(plan,dir);
  assert.equal(final.summary.paired,1);
  assert.equal(final.summary.improved,1);
  assert.deepEqual(final.summary.scoring.internal,plan.improver);
  assert.deepEqual(final.summary.scoring.external,{profile:'workbuddy',mode:'rule',llm:false});
  assert.deepEqual(final.summary.scoring.roleCalls,{grader:2,proposer:1});
  assert.equal(final.rows[0].usage.extra,40);
  assert.equal(final.rows[0].usage.judge.calls,3);
  await pair(async req=>{calls.push(req.action);return {};});
  assert.equal(calls.length,8);
  writeFileSync(path.join(dir,key,state.selection!.selected.delivery+'.files'),'{}');
  assert.equal((await pair(respond)).failure,'invalid seal');
  assert.equal(report(plan,dir).summary.paired,0);
});

test('interrupted roles replay verified earlier calls without repeating execution',async t=>{
  const {pair} = fixture(t);
  const stop = new AbortController();
  await assert.rejects(pair(async (req,signal)=>{
    if (req.action==='advise' && JSON.parse(req.prompt).role==='proposer') stop.abort();
    return respond(req,signal);
  },stop.signal));
  const calls:string[] = [];
  const result = await pair(async (req,signal)=>{
    calls.push(req.action);
    return respond(req,signal);
  });
  assert.equal(result.failure,undefined);
  assert.deepEqual(calls,['advise','execute','advise','judge','judge']);
});

test('downgrade and missing load evidence block selection and scoring',async t=>{
  const {pair,dir,plan} = fixture(t);
  for (const failure of ['mismatch','loading']) {
    const result = await pair(async (req,signal)=>{
      assert.equal(req.action,'execute');
      const response = await respond(req,signal);
      if (failure==='loading') delete response.loaded;
      else response.observed!.effort='low';
      return response;
    });
    assert.equal(result.failure,failure);
    assert.equal(report(plan,dir).summary.paired,0);
  }
});

test('missing runtimes remain unscored in offline reports and cannot replace sealed results',async t=>{
  const {plan,dir,key,pair}=fixture(t);
  recordUnavailable(path.join(dir,key),key);
  const pending=report(plan,dir);
  assert.equal(pending.summary.statuses.dependencies,1);
  assert.equal(pending.summary.paired,0);
  assert.equal(pending.summary.usage.executor.calls,0);
  await pair(respond);
  recordUnavailable(path.join(dir,key),key);
  assert.equal(report(plan,dir).summary.paired,1);
});

test('no observed gap retains the baseline, scores it once and keeps unknown usage unknown',async t=>{
  const {pair,plan,dir} = fixture(t);
  const actions:string[] = [];
  const state = await pair(async (req,signal)=>{
    actions.push(req.action);
    const response = await respond(req,signal);
    return req.action === 'execute' ? {...response,text:'complete',tokens:null} : response;
  });
  assert.equal(state.failure,undefined);
  assert.deepEqual(actions,['execute','advise','judge']);
  assert.deepEqual(state.selection?.selected,state.selection?.baseline);
  const result = report(plan,dir);
  assert.equal(result.summary.fallback,1);
  assert.equal(result.summary.tied,1);
  assert.equal(result.summary.usage.executor.missing,1);
  assert.equal(result.summary.usage.executor.tokens,null);
  assert.equal(result.rows[0].usage.extra,null);
});

test('an unconfirmed improver cannot produce a fallback score and checkpoints are bound to the pair',async t=>{
  const {pair,dir,key,plan} = fixture(t);
  const result = await pair(async (req,signal)=>{
    const response = await respond(req,signal);
    if (req.action==='advise') delete response.observed;
    return response;
  });
  assert.equal(result.failure,'unconfirmed');
  assert.equal(result.selection,undefined);
  assert.equal(report(plan,dir).summary.usage.judge.calls,0);
  await assert.rejects(runPair(plan,path.join(dir,key),pairKey(plan,'second','another'),'Produce a short report',
    respond,new AbortController().signal),/Invalid checkpoint/);
});

test('stronger model overrides only the improver, conversation reviews cannot claim a model',()=>{
  const group = configurations({...options,'improver-model':'model-y','improver-effort':'xhigh'})[0];
  assert.deepEqual(group.executor,options);
  assert.deepEqual(group.improver,{agent:'codex',model:'model-y',effort:'xhigh'});
  const current = configurations({...options,improver:'current'})[0];
  assert.deepEqual(current.improver,{agent:'current'});
  assert.throws(()=>configurations({...options,improver:'current','improver-model':'unverified'}));
  assert.throws(()=>makePlan(tasks,current,'holdout',env),/isolated/);
});

test('current conversation gets only public evidence, then resumes an unchanged original baseline',async t=>{
  const {dir} = fixture(t);
  const plan = makePlan(tasks,configurations({...options,improver:'current'})[0],'smoke',env);
  const key = pairKey(plan,'first',plan.orders[0].tasks[0].id);
  const actions:string[] = [];
  const adapter:Adapter = async (req,signal)=>{
    actions.push(req.action);
    assert.notEqual(req.action,'advise');
    if (req.action === 'execute') assert.equal(req.harness,'');
    return respond(req,signal);
  };
  const resume = (answer?:{key:string;result:unknown})=>runPair(plan,path.join(dir,key),key,
    'Produce a short report',adapter,new AbortController().signal,answer);
  const first = await resume();
  assert.equal(first.pending?.role,'grader');
  assert.equal(first.costs[0].loaded,'absent');
  assert.deepEqual(actions,['execute']);
  assert.equal((await resume({key:'unrelated',result:[]})).pending?.key,first.pending?.key);
  const index=JSON.parse(readFileSync(path.join(first.pending!.evidenceDirectory!,'trial-index.json'),'utf8'));
  assert.ok(index.documents.some((doc:{name:string})=>doc.name==='report'));
  const next = await resume({key:first.pending!.key,result:grade('fail','missing')});
  assert.equal(next.pending?.role,'proposer');
  assert.deepEqual(actions,['execute']);
  const final = await resume({key:next.pending!.key,result:{keep:'Insufficient evidence'}});
  assert.deepEqual(actions,['execute','judge']);
  assert.equal(final.pending,undefined);
  assert.equal(final.selection?.baseline.harness,'absent');
  assert.equal(report(plan,dir).summary.meanDelta,0);
});

test('a focused development task cannot select a holdout task or change the order of a formal run',()=>{
  const {development,holdout} = split(tasks,'office-v1-split-1');
  const group = configurations(options)[0];
  const plan = makePlan(tasks,group,'development',env,development[0].id);
  assert.deepEqual(plan.orders[0].tasks,[development[0]]);
  assert.equal(plan.estimates.pairs,1);
  assert.throws(()=>makePlan(tasks,group,'development',env,holdout[0].id));
  assert.throws(()=>makePlan(tasks,group,'holdout',env,holdout[0].id));
  assert.throws(()=>makePlan(tasks,group,'holdout',{local:true,platform:'test',codex:'test',
    python:'test',dependencies:'test',globalInstructions:[]}));
});

test('rescoring binds both sealed files and never invokes executor or improver',async t=>{
  const {dir,key,pair,plan} = fixture(t);
  const {importSelection} = await import('../../benchmarks/workbuddy/run.ts');
  await pair(respond);
  const derived = {...plan,rescoreOf:'old'};
  const second = pairKey(derived,'first',plan.orders[0].tasks[0].id);
  const target = path.join(dir,second);
  importSelection(path.join(dir,key),key,target,second);
  const actions:string[] = [];
  const result = await runPair(derived,target,second,'',(req,signal)=>{
    actions.push(req.action);
    return respond(req,signal);
  },new AbortController().signal);
  assert.deepEqual(actions,['judge','judge']);
  assert.equal(result.failure,undefined);
  assert.equal(report(derived,dir).summary.newRevisionPairs,1);
  assert.equal(report(derived,dir).summary.fullPassRateDelta,1);
  writeFileSync(path.join(dir,key,result.selection!.selected.delivery+'.files'),'{}');
  assert.throws(()=>importSelection(path.join(dir,key),key,path.join(dir,'tampered'),'tampered'),/invalid seal/);
});

test('first proposal compares two real trials even if the external score falls',async t=>{
  const {dir} = fixture(t);
  const item = split(tasks,'office-v1-split-1').development[0];
  const plan = makePlan(tasks,configurations(options)[0],'development',env,item.id,'first-proposal');
  const key = pairKey(plan,'first',item.id);
  const actions:string[] = [];
  const result = await runPair(plan,path.join(dir,key),key,'Produce a short report',async (req,signal)=>{
    actions.push(req.action);
    if (req.action==='judge') return {score:req.files.report===originalReport ? 1 : 0};
    if (req.action==='advise') {
      assert.equal(req.profile.agent,'codex');
      const {role,data,attemptId} = JSON.parse(req.prompt);
      assert.equal(role,'proposer');
      assert.deepEqual(Object.keys(data).sort(),['current','target','task']);
      return {observed:{...req.profile,source:'codex.thread/start'},
        text:JSON.stringify({attemptId,result:{content:'Check facts.'}})};
    }
    return respond(req,signal);
  },new AbortController().signal);
  assert.deepEqual(actions,['execute','advise','execute','judge','judge']);
  assert.equal(result.selection?.reason,'FIRST_PROPOSAL');
  const {summary} = report(plan,dir);
  assert.equal(summary.newRevisionPairs,1);
  assert.equal(summary.regressed,1);
  assert.equal(summary.meanDelta,-1);
});

const grade=(status:string,quote:string)=>[
  {id:'quality',status,quote,reason:'Inspect report',gap:null as string|null},
  {id:'preservation',status:'pass',quote,reason:'Report structure',gap:null as string|null},
];
const fixedGrade=()=>{
  const rows=grade('pass','complete');
  Object.assign(rows[1],{beforeQuote:'missing'});
  return rows;
};
const advice=(attemptId:string,result:unknown)=>({observed:{model:'gpt-6.1-terra',effort:'high',source:'codex.thread/start'},text:JSON.stringify({attemptId,result})});

test('current review resumes the same baseline and candidate through three checkpoints',async t=>{
  const {dir}=fixture(t);
  const plan=makePlan(tasks,configurations({...options,improver:'current'})[0],'smoke',env);
  const key=pairKey(plan,'first',plan.orders[0].tasks[0].id);
  const folder=path.join(dir,key);
  const go=(answer?:{key:string;result:unknown})=>runPair(plan,folder,key,'Produce a short report',respond,
    new AbortController().signal,answer);
  const readRuns=()=>{
    const records=path.join(folder,'wombat','workspaces');
    const db=new DatabaseSync(path.join(records,readdirSync(records)[0],'workspace.db'),{readOnly:true});
    try {
      return db.prepare("SELECT body FROM records WHERE owner='evaluation' AND kind='evaluation'")
        .all().flatMap(row=>JSON.parse(row.body as string).runs);
    } finally { db.close(); }
  };
  const first=await go();
  assert.equal(first.failure,undefined);
  const [original]=readRuns();
  assert.equal(original.status,'awaiting_review');
  const second=await go({key:first.pending!.key,result:grade('fail','missing')});
  assert.equal(second.pending?.role,'proposer');
  const third=await go({key:second.pending!.key,result:{content:'Check facts.\n',hypothesis:'Fewer gaps',
    scope:'Reports',counterexample:'Drafts',evidence:'quality'}});
  assert.equal(third.pending?.role,'grader');
  const last=await go({key:third.pending!.key,result:fixedGrade()});
  assert.equal(last.failure,undefined);
  assert.deepEqual(last.selection?.counts,{proposals:1,executed:1,adopted:1});
  const runs=readRuns();
  assert.equal(runs.length,2);
  assert.ok(runs.every(r=>r.status==='completed' && r.trials.length===1));
  assert.ok(runs.some(r=>r.runId===original.runId && r.trials[0].trialId===original.trials[0].trialId));
  const {summary}=report(plan,dir);
  assert.equal(summary.usage.executor.calls,2);
  assert.equal(summary.usage.improver.calls,3);
  assert.equal(summary.usage.improver.ms,null);
  assert.ok(summary.usage.improver.waitMs>=0);
  assert.equal(summary.newRevisionMeanDelta,1);
});

test('additional evidence resolves uncertainty and the trace reaches proposer, not judge',async t=>{
  const {pair}=fixture(t);
  let reviews=0,proposals=0;
  const state=await pair(async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),
      commands:[{itemId:'cmd',command:'python verify.py',output:'FileNotFoundError'}],
      events:[{kind:'command',phase:'finished',itemId:'cmd',exitCode:1}],
      traceComplete:false,views:{report:'formula missing in sheet A'}};
    if (req.action==='advise') {
      const {role,data,attemptId}=JSON.parse(req.prompt);
      const trace=JSON.parse(Buffer.from(req.evidence!['trial-trace.json'],'base64').toString());
      assert.equal(trace.commands[0].output,'FileNotFoundError');
      assert.equal(trace.events[0].exitCode,1);
      assert.ok(!req.prompt.includes('FileNotFoundError'));
      if (role==='grader' && data.checks[0].text==='missing') {
        reviews++;
        return advice(attemptId,data.retry?grade('fail','formula missing').slice(0,1):grade('unconfirmed','missing'));
      }
      if (role==='grader' && data.checks[0].reference) {
        const rows=grade('pass','complete');
        Object.assign(rows[1],{quote:'sheet A',beforeQuote:'sheet A'});
        return advice(attemptId,rows);
      }
      if (role==='proposer') {
        proposals++;
        assert.equal(data.evidence[0].quote,'formula missing');
      }
    }
    if (req.action==='judge') assert.doesNotMatch(JSON.stringify(req),/FileNotFound|formula missing/);
    return respond(req,signal);
  });
  assert.equal(state.failure,undefined);
  assert.equal(reviews,2);
  assert.equal(proposals,1);
  assert.equal(state.selection?.counts.adopted,1);
});

test('missing public deliverable fails despite a confident reply and unrelated changed file',async t=>{
  const {dir,key,plan}=fixture(t);
  const result=await runPair(plan,path.join(dir,key),key,'Return "output/required.xlsx"',async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),text:'complete',files:{'scratch.txt':'dGVzdA=='}};
    if (req.action==='advise' && JSON.parse(req.prompt).role==='proposer') {
      const {data,attemptId}=JSON.parse(req.prompt);
      assert.equal(data.evidence[0].id,'delivery');
      return advice(attemptId,{keep:'Need more input'});
    }
    return respond(req,signal);
  },new AbortController().signal);
  assert.equal(result.selection?.criteria.find(c=>c.criterionId==='delivery')?.status,'fail');
});

for (const invalid of [false,true]) test('distinguish inconclusive review and invalid replies '+invalid,async t=>{
  const {pair,plan,dir}=fixture(t);
  const result=await pair(async(req,signal)=>{
    if (req.action==='advise') {
      const {attemptId,data}=JSON.parse(req.prompt);
      return advice(attemptId,invalid?{}:grade('unconfirmed','missing').slice(0,data.checks.length));
    }
    return respond(req,signal);
  });
  assert.equal(result.selection?.reason,invalid?'REVIEW_UNAVAILABLE':'INSUFFICIENT_EVIDENCE');
  assert.ok(!result.selection?.gaps.includes('NO_OBSERVED_FAILURE'));
  const {summary}=report(plan,dir);
  assert.equal(summary.baselineCriteria.unconfirmed,invalid?2:1);
  assert.equal(summary.newRevisionMeanDelta,null);
  assert.equal(summary.newRevisionTies,0);
  assert.equal(summary.proposals,0);
});

test('judge retries are bounded per delivery and unrelated answers never spend a retry',async t=>{
  const {pair,dir,key,plan}=fixture(t);
  let grades=0;
  const adapter:Adapter=async(req,signal)=>{
    if (req.action==='judge') { grades++; throw new Error('judge'); }
    return respond(req,signal);
  };
  await pair(adapter);
  await runPair(plan,path.join(dir,key),key,'Produce a short report',adapter,new AbortController().signal,
    {key:'other',result:[]});
  assert.equal(grades,1);
  await pair(adapter);
  const result=await pair(adapter);
  assert.equal(grades,2);
  assert.equal(result.failure,'judge');
  assert.equal(result.costs.at(-1)?.action,'judge');
});

test('protocol error keeps a safe stage and code',async t=>{
  const {pair}=fixture(t);
  const failed=await pair(async()=>{throw new Error('protocol');});
  assert.equal(failed.failure,'protocol');
  assert.equal(failed.costs[0].action,'execute');
  assert.equal(failed.costs[0].failure,'protocol');
});

test('development partitions are disjoint and the public Web assessment stays separate',()=>{
  const roles=configurations(options)[0];
  for (const [suite,n] of [['code',80],['web',70]] as const) {
    const all=Array.from({length:n},(_,i)=>({id:'item'+i,category:'group'+i%7}));
    const plan=makePlan(all,roles,'development',null,undefined,'single-rsi',suite);
    assert.equal(plan.orders[0].tasks.length,n/2);
    assert.equal(plan.dataset,'wb-bench-'+suite+'-v1.0');
    assert.equal(plan.judge.llm,suite==='web');
    assert.throws(()=>makePlan(all,roles,'holdout',null,undefined,'single-rsi',suite));
    assert.throws(()=>makePlan(all,roles,'development',env,undefined,'single-rsi',suite));
  }
});

test('the independent static assessment checks quotes and meters its own model',async t=>{
  const {dir}=fixture(t);
  const local={local:true as const,codex:'v',python:'v',dependencies:'v',globalInstructions:[],platform:'darwin'};
  const plan=makePlan(tasks,configurations(options)[0],'development',local,undefined,'single-rsi','web');
  const key=pairKey(plan,'first',plan.orders[0].tasks[0].id);
  let reviews=0;
  const go=()=>runPair(plan,path.join(dir,key),key,'Make a page',async(req,signal)=>{
    assert.notEqual(req.action,'judge');
    if (req.action==='execute') return {...await respond(req,signal),text:'complete',
      files:{'index.html':Buffer.from('content').toString('base64')}};
    if (req.action==='advise' && req.evidence?.['files-index.json']) {
      const data=JSON.parse(req.prompt);
      assert.deepEqual(Object.keys(data),['task','dimensions','instruction']);
      assert.equal(req.evidence['trial-trace.json'],undefined);
      return {observed:{model:'gpt-6.1-terra',effort:'high',source:'codex.thread/start'},tokens:8,
        text:JSON.stringify(data.dimensions.map((dimension:string)=>({dimension,points:1,
          name:'index.html',reason:'Partial',quote:reviews?'content':'invented'})))};
    }
    return respond(req,signal);
  },new AbortController().signal);
  assert.equal((await go()).failure,'unscored');
  reviews++;
  assert.equal((await go()).failure,undefined);
  const result=report(plan,dir);
  assert.equal(result.rows[0].baseline,0.5);
  assert.equal(result.rows[0].usage.judge.tokens,16);
  assert.deepEqual(result.summary.scoring.external,{profile:'public-static',mode:'static',llm:true,model:plan.improver});
  assert.deepEqual(result.summary.scoring.roleCalls,{grader:1});
  assert.equal(result.summary.paired,1);
  assert.throws(()=>rescorePlan(plan,local));
});

test('the proposer gets both preserved behavior and failures without extra evidence IDs',async t=>{
  const {pair}=fixture(t);
  let verified=false;
  const state=await pair(async(req,signal)=>{
    if (req.action==='advise') {
      const {role,data}=JSON.parse(req.prompt);
      if (role==='proposer') {
        assert.deepEqual(data.evidence.map((row:{id:string})=>row.id),['quality']);
        assert.ok(data.constraints.some((r:{criterionId:string;reason:string})=>
          r.criterionId==='preservation' && r.reason==='Report structure'));
        verified=true;
      }
    }
    return respond(req,signal);
  });
  assert.equal(state.failure,undefined);
  assert.equal(verified,true);
});

for (const mode of ['valid','missing','sibling','ambiguous','other']) test('scoped directory delivery '+mode,async t=>{
  const {dir,key,plan}=fixture(t);
  const root='input/workspace/out/';
  const prompt='Read-only inputs. 只能修改 `out/`。提交 `'+root+'index.json` 和 `'+root+'report.md`。';
  const result=await runPair(plan,path.join(dir,key),key,prompt,async(req,signal)=>{
    const response=await respond(req,signal);
    if (req.action!=='execute') return response;
    const originals:Record<string,string>={[root+'.keep']:sha(''),source:sha('input')};
    const files:Record<string,string>={[root+'.keep']:'',source:Buffer.from('input').toString('base64'),
      [root+'parts/file']:'YQ==',[root+'index.json']:'e30='};
    if (mode!=='missing') files[root+'report.md']='YQ==';
    if (mode==='sibling') files['input/workspace/out-old/bad']='YQ==';
    if (mode==='ambiguous') {originals['other/out/file']=sha('a');files['other/out/file']='YQ==';}
    if (mode==='other') files.source='YQ==';
    return {...response,text:'complete',originals,files};
  },new AbortController().signal);
  const rows=result.selection?.criteria;
  assert.equal(rows?.find(c=>c.criterionId==='inputs')?.status,['valid','missing'].includes(mode)?'pass':'fail');
  assert.equal(rows?.find(c=>c.criterionId==='delivery')?.status,['missing','ambiguous'].includes(mode)?'fail':'pass');
});

test('an explicitly permitted in-place update preserves read-only input files',async t=>{
  const {dir,key,plan}=fixture(t);
  const name='input/workspace/output/report.yaml';
  const state=await runPair(plan,path.join(dir,key),key,'Read-only inputs. Update only "'+name+'".',async(req,signal)=>{
    const response=await respond(req,signal);
    if (req.action!=='execute') return response;
    return {...response,text:'complete',originals:{[name]:sha('before'),source:sha('input')},
      files:{[name]:Buffer.from('updated').toString('base64'),source:Buffer.from('input').toString('base64')}};
  },new AbortController().signal);
  assert.deepEqual(state.selection?.criteria.map(c=>c.status),['pass','pass','pass','pass','pass']);
});

test('role reads the entire trial and cites the middle of an early output beyond inline limits',async t=>{
  const {pair}=fixture(t);
  const quote='YAML parsed; counts and ordering verified';
  const output='x'.repeat(180000)+quote+'y'.repeat(180000);
  const content=Buffer.from('before\n'.repeat(30000)+'cell 70\n'+'after\n'.repeat(30000)).toString('base64');
  const state=await pair(async(req,signal)=>{
    if (req.action==='execute') {
      const commands=Array.from({length:40},(_,i)=>({itemId:'c'+i,command:'verify '+i,output:i===0?output:'ok'}));
      return {...await respond(req,signal),commands,traceComplete:true,
        files:{'output/result.md':content,'../AGENTS.md':content},
        events:commands.flatMap(({itemId})=>[{itemId,kind:'command' as const,phase:'started' as const},
          {itemId,kind:'command' as const,phase:'finished' as const,exitCode:0}])};
    }
    if (req.action==='advise') {
      const {attemptId,role,data}=JSON.parse(req.prompt);
      assert.equal(role,'grader');
      assert.equal(data.trace.events,80);
      assert.ok(!req.prompt.includes(quote));
      const files=req.evidence!;
      assert.ok(Object.keys(files).every(name=>!name.includes('/') && name!=='AGENTS.md'));
      const trace=JSON.parse(Buffer.from(files['trial-trace.json'],'base64').toString());
      assert.equal(trace.commands[0].output,output);
      assert.equal(trace.events.length,80);
      assert.equal(files['trial-0.md'],content);
      const rows=grade('pass',quote);
      rows[1].quote='cell 70';
      return advice(attemptId,rows);
    }
    return respond(req,signal);
  });
  assert.equal(state.failure,undefined);
  assert.deepEqual(state.selection?.criteria.find(row=>row.criterionId==='quality')?.itemIds,['c0']);
  assert.equal(state.costs.filter(c=>c.action==='advise').length,1);
});

for (const regression of [false,true]) test('an anchored fix is separate from unknowns and regressions '+regression,async t=>{
  const {pair}=fixture(t);
  const result=await pair(async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),views:{report:req.harness && regression?'rows=0':'rows=3'}};
    if (req.action==='advise') {
      const {attemptId,data,role}=JSON.parse(req.prompt);
      if (data.retry) return advice(attemptId,[{id:'preservation',status:'fail',quote:'rows=0',beforeQuote:'rows=3',reason:'Rows lost',gap:null}]);
      if (role==='grader' && data.checks[0].text==='complete') {
        assert.equal(data.checks[0].reference.status,'fail');
        assert.equal(data.checks[1].reference.reason,'Report structure');
        const rows=grade('pass','complete');
        rows[0].gap='Unrelated assumptions still unknown';
        if (regression) rows[1].status='fail';
        else Object.assign(rows[1],{quote:'rows=3',beforeQuote:'rows=3'});
        return advice(attemptId,rows);
      }
    }
    return respond(req,signal);
  });
  assert.equal(result.selection?.counts.adopted,regression?0:1);
  assert.equal(result.selection?.candidates?.[0].reason,regression?'regressed':'improved');
  assert.equal(result.selection?.candidates?.[0].criteria[2].gap,'Unrelated assumptions still unknown');
});

for (const paired of [true,false]) test('a first-pass preservation claim requires paired delivery excerpts '+paired,async t=>{
  const {pair}=fixture(t);
  let comparisons=0;
  const result=await pair(async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),views:{report:req.harness?'B2=10\nC2=1':'B2=10'}};
    if (req.action==='advise') {
      const {role,data,attemptId}=JSON.parse(req.prompt);
      if (role==='grader' && data.checks[0].reference) {
        assert.ok(req.evidence?.['prior-index.json']);
        assert.equal(req.evidence?.['prior-trace.json'],undefined);
        comparisons++;
        const rows=grade('pass','complete');
        Object.assign(rows[1],{quote:'B2=10',...(paired ? {beforeQuote:'B2=10'} : {})});
        return advice(attemptId,data.retry ? rows.slice(1) : rows);
      }
    }
    return respond(req,signal);
  });
  assert.equal(result.selection?.counts.adopted,Number(paired));
  assert.equal(result.selection?.candidates?.[0].reason,paired?'improved':'unconfirmed');
  assert.equal(comparisons,paired?1:3);
});

for (const scenario of ['gap','loss','no-defect']) test('review a provisional baseline finding once before proposing '+scenario,async t=>{
  const {pair}=fixture(t);
  let passes=0,proposals=0;
  const result=await pair(async(req,signal)=>{
    if (req.action==='advise') {
      const {role,data,attemptId}=JSON.parse(req.prompt);
      if (role==='grader') {
        passes++;
        const rows=grade('pass','missing');
        if (data.retry) {
          assert.equal(data.checks[0].purpose,'improve');
          assert.equal(data.retry[0].quote,'missing');
          if (scenario!=='no-defect') rows[0].status='fail';
          return advice(attemptId,rows.slice(0,data.checks.length));
        }
        if (scenario==='loss') rows[1].status='fail';
        else rows[0].gap='Recheck coverage';
        return advice(attemptId,rows);
      }
      if (role==='proposer') {
        proposals++;
        assert.deepEqual(data.evidence.map((x:{id:string})=>x.id),['quality']);
        assert.ok(data.acceptance.some((x:{id:string;rubric:string})=>x.id==='quality' && x.rubric));
        return advice(attemptId,{keep:'No further change'});
      }
    }
    return respond(req,signal);
  });
  assert.equal(result.failure,undefined);
  assert.equal(passes,2);
  assert.equal(proposals,scenario==='no-defect'?0:1);
  assert.equal(result.selection?.criteria[2].status,scenario==='no-defect'?'pass':'fail');
  assert.equal(result.selection?.criteria[3].status,'pass');
});

for (const change of ['summary','record','deleted','values']) test('Code reports without explicit prompt paths retain their shape '+change,async t=>{
  const {dir}=fixture(t);
  const local={local:true as const,codex:'v',python:'v',dependencies:'v',globalInstructions:[],platform:'darwin'};
  const plan=makePlan(tasks,configurations(options)[0],'development',local,undefined,'single-rsi','code');
  const key=pairKey(plan,'first',plan.orders[0].tasks[0].id);
  const state=await runPair(plan,path.join(dir,key),key,'Clean conflicting labels',async(req,signal)=>{
    if (req.action==='advise') {
      const {role,data,attemptId}=JSON.parse(req.prompt);
      if (role==='grader' && data.checks[0].reference) {
        const rows=grade('pass','"rows"');
        Object.assign(rows[1],{quote:'"rows"',beforeQuote:'"rows"'});
        return advice(attemptId,rows);
      }
    }
    const response=await respond(req,signal);
    if (req.action!=='execute') return response;
    const summary=req.harness && change==='summary'?{count:2}:{samples:req.harness?3:2};
    const rows=[1,2].map(i=>req.harness && change==='record'?{other:i}:{id:i});
    const files:Record<string,string>={'log.txt':Buffer.from('"rows"').toString('base64')};
    if (!(req.harness && change==='deleted')) files['output/out.json']=Buffer.from(JSON.stringify({rows,summary})).toString('base64');
    return {...response,originals:{},files};
  },new AbortController().signal);
  assert.equal(state.failure,undefined);
  assert.equal(state.selection?.counts.adopted,Number(change==='values'));
  assert.equal(state.selection?.candidates?.[0].criteria.find(x=>x.criterionId==='structure')?.status,change==='values'?'pass':'fail');
});

for (const state of ['restored','still-failing','unsupported','unknown']) test('recheck prior failed constraints without weakening selection '+state,async t=>{
  const {pair}=fixture(t);
  const result=await pair(async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),views:{report:req.harness?'rows=3':'rows=2'}};
    if (req.action==='advise') {
      const {role,attemptId,data}=JSON.parse(req.prompt);
      if (role==='grader') {
        const candidate=Boolean(data.checks[0].reference);
        const rows=grade(candidate?'pass':'fail',candidate?'rows=3':'rows=2');
        rows[1].status=candidate?(state==='still-failing'?'fail':'pass'):(state==='unknown'?'unconfirmed':'fail');
        if (candidate && state!=='unknown') {
          assert.ok(req.evidence?.['prior-index.json']);
          assert.equal(data.checks.at(-1).reference.status,'fail');
          Object.assign(rows[1],{beforeQuote:state==='unsupported'?'invented':'rows=2'});
        }
        return advice(attemptId,data.checks.length===1?rows.slice(1):rows);
      }
    }
    return respond(req,signal);
  });
  assert.equal(result.failure,undefined);
  assert.equal(result.selection?.counts.adopted,Number(state==='restored'));
  assert.equal(result.selection?.candidates?.[0].reason,
    state==='restored'?'improved':state==='still-failing'?'criterion_failed':'unconfirmed');
});

test('path lists are navigation, not evidence of successful content checks',async t=>{
  const {pair}=fixture(t);
  const text='Changed paths: ["report"]';
  const result=await pair(async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),text};
    if (req.action==='advise') return advice(JSON.parse(req.prompt).attemptId,grade('pass',text));
    return respond(req,signal);
  });
  assert.equal(result.selection?.reason,'REVIEW_UNAVAILABLE');
  assert.equal(result.selection?.criteria[2].status,'unconfirmed');
});

test('a failed reviewer citation retries with instructions to use sealed evidence',async t=>{
  const {pair}=fixture(t);
  let calls=0;
  const state=await pair(async(req,signal)=>{
    if (req.action==='advise') {
      const {role,instruction,attemptId}=JSON.parse(req.prompt);
      if (role==='grader' && ++calls<=2) {
        if (calls===2) {
          assert.match(instruction,/previous response did not validate/);
          assert.match(instruction,/Check 1 has no supporting excerpt/);
          assert.doesNotMatch(instruction,/independent import printed/);
        }
        const rows=grade('fail','missing');
        if (calls===1) rows[0].quote='My independent import printed a result';
        return advice(attemptId,rows);
      }
    }
    return respond(req,signal);
  });
  assert.equal(state.failure,undefined);
  assert.equal(calls,3);
  assert.equal(state.selection?.counts.adopted,1);
});

test('complementary invalid reviewer replies cannot combine into an adoption',async t=>{
  const {pair}=fixture(t);
  let calls=0;
  const state=await pair(async(req,signal)=>{
    if (req.action==='advise') {
      const {role,data,attemptId}=JSON.parse(req.prompt);
      if (role==='grader' && data.checks[0].reference) {
        const rows=fixedGrade();
        rows[calls++===0?1:0].quote='unsupported excerpt';
        return advice(attemptId,rows);
      }
    }
    return respond(req,signal);
  });
  assert.equal(calls,2);
  assert.equal(state.selection?.counts.adopted,0);
  assert.equal(state.selection?.candidates?.[0].reason,'unconfirmed');
  assert.equal(state.selection?.candidates?.[0].criteria[3].status,'pass');
});

test('a baseline quote cannot prove a candidate passed',async t=>{
  const {pair}=fixture(t);
  const state=await pair(async(req,signal)=>{
    if (req.action==='advise') {
      const {attemptId,data,role}=JSON.parse(req.prompt);
      if (role==='grader' && data.checks[0].reference) return advice(attemptId,grade('pass','missing'));
    }
    return respond(req,signal);
  });
  assert.equal(state.selection?.counts.adopted,0);
  assert.equal(state.selection?.candidates?.[0].reason,'unconfirmed');
});

for (const group of ['single-rsi','first-proposal']) test('current '+group+' reuses submitted answers after candidate interruption',async t=>{
  const {dir}=fixture(t);
  const item=split(tasks,'office-v1-split-1').development[0];
  const plan=makePlan(tasks,configurations({...options,improver:'current'})[0],'development',env,item.id,group);
  const key=pairKey(plan,'first',item.id);
  const stop=new AbortController();
  const calls:string[]=[];
  const resume=(answer?:{key:string;result:unknown},interrupt=false)=>runPair(plan,path.join(dir,key),key,
    'Produce a short report',async(req,signal)=>{
      assert.notEqual(req.action,'advise');
      if (req.action==='execute') {
        calls.push(req.harness?'candidate':'baseline');
        if (interrupt) stop.abort();
      }
      return respond(req,signal);
    },interrupt ? stop.signal : new AbortController().signal,answer);
  let state=await resume();
  if (group==='single-rsi') state=await resume({key:state.pending!.key,result:grade('fail','missing')});
  else state=await resume({key:state.pending!.key,result:{}});
  assert.equal(state.pending?.role,'proposer');
  const result=group==='first-proposal' ? {content:'Check facts.'} :
    {content:'Check facts.',hypothesis:'More facts',scope:'Reports',counterexample:'Drafts',evidence:'quality'};
  await assert.rejects(resume({key:state.pending!.key,result},true));
  state=await resume();
  if (group==='single-rsi') {
    assert.equal(state.pending?.role,'grader',state.failure ?? 'Expected the candidate review');
    state=await resume({key:state.pending!.key,result:fixedGrade()});
  }
  assert.equal(state.pending,undefined);
  assert.equal(state.failure,undefined);
  assert.equal(state.selection?.counts.adopted,1);
  assert.deepEqual(calls,['baseline','candidate','candidate']);
  assert.equal(state.costs.filter(c=>c.action==='advise').length,group==='single-rsi'?3:2);
});

for (const [quote,exitCode] of [['verify formula',0],['error marker',2],['error marker',undefined]] as const) {
  test('a pass needs output from a successful command: '+quote+' / '+exitCode,async t=>{
    const {pair}=fixture(t);
    const result=await pair(async(req,signal)=>{
      if (req.action==='execute') return {...await respond(req,signal),
        commands:[{itemId:'cmd',command:'verify formula',output:'error marker'}],
        events:[{itemId:'cmd',kind:'command',phase:'finished',exitCode}]};
      if (req.action==='advise') return advice(JSON.parse(req.prompt).attemptId,grade('pass',quote));
      return respond(req,signal);
    });
    assert.equal(result.selection?.reason,'REVIEW_UNAVAILABLE');
    assert.equal(result.selection?.criteria[2].status,'unconfirmed');
  });
}

test('failed command output can document a failure',async t=>{
  const {pair}=fixture(t);
  const state=await pair(async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),
      commands:[{itemId:'cmd',command:'check',output:'broken link'}],
      events:[{itemId:'cmd',kind:'command',phase:'finished',exitCode:1}]};
    if (req.action==='advise') {
      const {role,attemptId}=JSON.parse(req.prompt);
      if (role==='proposer') return advice(attemptId,{keep:'No hypothesis'});
      const rows=grade('fail','missing');
      rows[0].quote='broken link';
      return advice(attemptId,rows);
    }
    return respond(req,signal);
  });
  assert.deepEqual(state.selection?.criteria[2].itemIds,['cmd']);
  assert.equal(state.selection?.criteria[2].status,'fail');
});

for (const prompt of ['Deliver /workspace/output/report.xlsx.', 'Deliver "output/Q1 Report.xlsx"',
  'Deliver `/workspace/output/Q1 Report.xlsx`']) test('do not substitute scratch files: '+prompt,async t=>{
  const {dir,key,plan}=fixture(t);
  const result=await runPair(plan,path.join(dir,key),key,prompt,async(req,signal)=>{
    if (req.action==='execute') return {...await respond(req,signal),text:'complete',files:{'scratch.txt':'eA=='}};
    if (req.action==='advise' && JSON.parse(req.prompt).role==='proposer')
      return advice(JSON.parse(req.prompt).attemptId,{keep:'No hypothesis'});
    return respond(req,signal);
  },new AbortController().signal);
  assert.equal(result.selection?.criteria[1].status,'fail');
});

for (const renamed of [true,false]) test('structured output preserves common record fields, rename='+renamed,async t=>{
  const {dir,key,plan}=fixture(t);
  const name='output/Q1 Report.yaml';
  const result=await runPair(plan,path.join(dir,key),key,'Update only "/workspace/'+name+'".',async(req,signal)=>{
    if (req.action==='advise') {
      const {role,data,attemptId}=JSON.parse(req.prompt);
      if (role==='grader' && data.checks[0].reference) {
        const rows=grade('pass','items:');
        Object.assign(rows[1],{quote:'items:',beforeQuote:'items:'});
        return advice(attemptId,rows);
      }
    }
    const reply=await respond(req,signal);
    if (req.action!=='execute') return reply;
    const rows=req.harness ? (renamed?'  - renamed: a\n  - renamed: b':'  - path: b\n    new: note') :
      '  - path: a\n    optional: extra\n  - path: b';
    return {...reply,files:{[name]:Buffer.from('items:\n'+rows).toString('base64')}};
  },new AbortController().signal);
  assert.equal(result.selection?.criteria[1].status,'pass');
  assert.equal(result.selection?.counts.adopted,renamed?0:1);
  const candidate=result.selection?.candidates?.[0];
  assert.equal(candidate?.reason,renamed?'regressed':'improved');
  assert.equal(candidate?.criteria.find(c=>c.criterionId==='structure')?.status,renamed?'fail':'pass');
});
test('rescore fingerprints updated judge dependencies and rejects unrelated drift',()=>{
  const local={local:true as const,platform:'local',python:'3.12',codex:'version',globalInstructions:[],dependencies:'old'};
  const plan=makePlan(tasks,configurations(options)[0],'smoke',local);
  const changed={...local,dependencies:'new'};
  const derived=rescorePlan(plan,changed);
  assert.equal(derived.rescoreOf,digest(plan));
  assert.deepEqual(derived.environment,local);
  assert.equal(derived.graderRevision?.dependencies,'new');
  assert.notEqual(digest(derived),digest(rescorePlan(plan,local)));
  assert.throws(()=>rescorePlan(plan,{...changed,python:'different'}),/Runtime changed/);
  assert.throws(()=>rescorePlan(plan,{...changed,globalInstructions:['different']}),/Runtime changed/);
});

for (const scenario of ['unchanged','unsupported','invented','wrong-file','new-loss','moved','moved-loss','partial-cell']) {
  test('preservation requires matched output evidence: '+scenario,async t=>{
    const {pair}=fixture(t);
    const prior='C2=order-4\nE2=-1.555';
    const now=scenario==='new-loss'?'C2=order-4\nE2=-1.55':scenario.startsWith('moved')?'C3=order-4\nE3=-1.555':prior;
    const quote=now.split('\n')[1];
    const file='output/data.xlsx';
    let reviews=0;
    const result=await pair(async (req,signal)=>{
      if (req.action==='execute') {
        const source=Buffer.from('public input');
        const view=req.harness?now+'\nF2=source':prior;
        return {...await respond(req,signal),originals:{'input.txt':sha(source)},
          files:{'input.txt':source.toString('base64'),[file]:Buffer.from(view).toString('base64'),
            'other.txt':Buffer.from('other file only').toString('base64')},
          views:{[file]:view},commands:[{itemId:'verify',command:'inspect',output:'trace only'}]};
      }
      if (req.action==='advise') {
        const {attemptId,role,data}=JSON.parse(req.prompt);
        const files=req.evidence!;
        if (data.retry) {
          reviews++;
          assert.equal(role,'grader');
          assert.deepEqual(data.checks.map((v:{id:string})=>v.id),['preservation']);
          assert.equal(data.retry[0].quote,quote);
          const index=JSON.parse(Buffer.from(files['prior-index.json'],'base64').toString());
          assert.equal(index.trace,undefined);
          assert.deepEqual(index.documents.map((entry:{name:string})=>entry.name),[file,'other.txt']);
          assert.equal(Buffer.from(files[index.documents[0].extracted],'base64').toString(),prior);
          assert.equal(files['prior-trace.json'],undefined);
          const beforeQuote=scenario==='partial-cell'?'E2=-1.55':scenario==='invented'?'E2=888':scenario==='wrong-file'?'other file only':'E2=-1.555';
          const status=['unsupported','new-loss','moved-loss'].includes(scenario)?'fail':'pass';
          return advice(attemptId,[{id:'preservation',status,quote,beforeQuote,reason:'Compared order-4',gap:null}]);
        }
        assert.equal(Boolean(files['prior-index.json']),role==='grader' && Boolean(data.checks[0].reference));
        if (role==='grader' && data.checks[0].reference) {
          const rows=grade('pass','F2=source');
          rows[1]={...rows[1],status:'fail',quote};
          return advice(attemptId,rows);
        }
      }
      return respond(req,signal);
    });
    const adopted=scenario==='unchanged'||scenario==='moved';
    const candidate=result.selection?.candidates?.[0];
    assert.equal(candidate?.reason,adopted?'improved':scenario==='new-loss'?'regressed':'unconfirmed');
    assert.equal(result.selection?.counts.adopted,Number(adopted));
    assert.equal(reviews,adopted || scenario==='new-loss'?1:2);
    assert.equal(result.costs.filter(c=>c.action==='execute').length,2);
    assert.equal(result.costs.filter(c=>c.action==='judge').length,adopted?2:1);
  });
}

test('interactive preservation recheck resumes only the disputed check',async t=>{
  const {dir}=fixture(t);
  const plan=makePlan(tasks,configurations({...options,improver:'current'})[0],'smoke',env);
  const key=pairKey(plan,'first',plan.orders[0].tasks[0].id);
  const resume=(answer?:{key:string;result:unknown})=>runPair(plan,path.join(dir,key),key,'Produce a short report',
    async(req,signal)=>{
      const reply=await respond(req,signal);
      if (req.action==='execute') return {...reply,views:{report:'total=1.555'}};
      return reply;
    },new AbortController().signal,answer);
  let state=await resume();
  state=await resume({key:state.pending!.key,result:grade('fail','missing')});
  state=await resume({key:state.pending!.key,result:{content:'Check facts.',hypothesis:'More facts',scope:'Reports',
    counterexample:'Drafts',evidence:'quality'}});
  const rows=grade('pass','complete');
  rows[1]={...rows[1],status:'fail',quote:'total=1.555'};
  state=await resume({key:state.pending!.key,result:rows});
  assert.equal(state.pending?.role,'grader');
  assert.match(state.pending!.contract,/beforeQuote/);
  const files=readdirSync(state.pending!.evidenceDirectory!);
  assert.ok(files.includes('prior-index.json') && !files.includes('prior-trace.json'));
  state=await resume({key:state.pending!.key,result:[{...rows[1],status:'pass',beforeQuote:'total=1.555',reason:'Same value'}]});
  assert.equal(state.failure,undefined);
  assert.equal(state.selection?.counts.adopted,1);
  assert.equal(state.costs.filter(c=>c.action==='execute').length,2);
  assert.equal(state.costs.filter(c=>c.action==='advise').length,4);
});

const repairProposal=(content:string)=>({content,hypothesis:'Check gaps and totals',scope:'Reports',
  counterexample:'Drafts',evidence:'quality'});
const rejectedGrade=()=>[
  {id:'quality',status:'pass',quote:'removed',reason:'Gap closed',gap:null},
  {id:'preservation',status:'fail',quote:'removed',beforeQuote:'missing',reason:'Lost the total',gap:null},
];
const repairAdapter:Adapter=async (req,signal)=>{
  const reply=await respond(req,signal);
  if (req.action==='execute' && req.harness==='Drop total.') return {...reply,text:'removed',
    files:{report:Buffer.from('removed').toString('base64')},commands:[{itemId:'cmd',command:'list',output:'lost total'}]};
  return reply;
};

for (const scenario of ['repair','regress','duplicate','keep','unknown','budget','interrupt']) {
  test('bounded multi-rsi with sealed evidence: '+scenario, async t=>{
    const {dir,plan:single}=fixture(t);
    const plan=makePlan(tasks,configurations(options)[0],'smoke',env,undefined,'multi-rsi');
    assert.equal(plan.budget.rounds,2);
    assert.equal(plan.estimates.maxExecutor,3*plan.estimates.pairs);
    assert.notEqual(digest(single),digest(plan));
    if (scenario==='budget') plan.budget.sessions=7;
    const key=pairKey(plan,'first',plan.orders[0].tasks[0].id);
    const folder=path.join(dir,key);
    const calls:string[]=[];
    const stop=new AbortController();
    let repairs=0;
    const adapter:Adapter=async(req,signal)=>{
      if (req.action==='advise') {
        const {role,data,attemptId}=JSON.parse(req.prompt);
        calls.push(role);
        if (role==='proposer') {
          if (!data.rejected) return advice(attemptId,repairProposal('Drop total.'));
          repairs++;
          assert.equal(data.current,null);
          assert.equal(data.rejected.content,'Drop total.');
          assert.equal(data.rejected.trace.index,'evidence/rejected-index.json');
          assert.equal(data.rejected.reason,'regressed');
          assert.equal(data.rejected.checks.find((c:{id:string})=>c.id==='preservation').outcome,'regressed');
          assert.match(JSON.stringify(data.rejected),/Lost the total/);
          assert.match(Buffer.from(req.evidence!['rejected-trace.json'],'base64').toString(),/lost total/);
          assert.ok(req.evidence!['trial-index.json']);
          assert.ok(!calls.includes('judge'));
          if (scenario==='interrupt' && repairs===1) stop.abort();
          return advice(attemptId,scenario==='keep'?{keep:'No alternative'}:
            repairProposal(scenario==='duplicate'?'Drop total.  ':scenario==='regress'?'Also drop total.':'Check facts.'));
        }
        assert.ok(!req.evidence?.['rejected-index.json']);
        if (data.checks[0].text==='removed') {
          if (scenario==='unknown') return advice(attemptId,data.checks.map((check:{id:string})=>({
            id:check.id,status:'unconfirmed',quote:'removed',reason:'Inconclusive',gap:null})));
          return advice(attemptId,rejectedGrade());
        }
      } else calls.push(req.action);
      if (req.action==='execute' && req.harness==='Also drop total.') {
        return {...await respond(req,signal),text:'removed',files:{report:Buffer.from('removed').toString('base64')}};
      }
      if (req.action==='judge') assert.notEqual(req.files.report,Buffer.from('removed').toString('base64'));
      return repairAdapter(req,signal);
    };
    const go=(signal:AbortSignal)=>runPair(plan,folder,key,'Produce a short report',adapter,signal);
    if (scenario==='interrupt') await assert.rejects(go(stop.signal));
    const state=await go(new AbortController().signal);
    assert.equal(state.failure,undefined);
    const summary=report(plan,dir).summary;
    const second=['repair','regress','interrupt'].includes(scenario);
    const adopted=['repair','interrupt'].includes(scenario);
    assert.equal(repairs,scenario==='interrupt'?2:['unknown','budget'].includes(scenario)?0:1);
    assert.equal(calls.filter(c=>c==='execute').length,second?3:2);
    assert.equal(summary.repairExecutions,Number(second));
    assert.equal(summary.repairAdoptions,Number(adopted));
    assert.equal(summary.meanDelta,Number(adopted));
    assert.equal(summary.fallback,Number(!adopted));
    assert.deepEqual(state.selection?.candidates?.map(c=>c.round),second?[1,2]:[1]);
    if (adopted) assert.deepEqual(state.selection?.selected,state.selection?.candidates?.[1].trial);
    if (scenario==='duplicate') assert.ok(state.selection?.gaps.includes('REPEATED_PROPOSAL'));
    const count=calls.length;
    await go(new AbortController().signal);
    assert.equal(calls.length,count);
  });
}

test('current reviewer resumes the repair proposer and grader without replaying either execution', async t=>{
  const {dir}=fixture(t);
  const plan=makePlan(tasks,configurations({...options,improver:'current'})[0],'smoke',env,undefined,'multi-rsi');
  const key=pairKey(plan,'first',plan.orders[0].tasks[0].id);
  const go=(answer?:{key:string;result:unknown})=>runPair(plan,path.join(dir,key),key,'Produce a short report',
    repairAdapter,new AbortController().signal,answer);
  let state=await go();
  for (const result of [grade('fail','missing'),repairProposal('Drop total.'),rejectedGrade()]) {
    state=await go({key:state.pending!.key,result});
  }
  assert.equal(state.pending?.role,'proposer');
  assert.equal(state.pending?.position,5);
  assert.match(JSON.stringify(state.pending?.data),/Lost the total/);
  state=await go({key:state.pending!.key,result:repairProposal('Check facts.')});
  assert.equal(state.pending?.role,'grader');
  state=await go({key:state.pending!.key,result:fixedGrade()});
  assert.equal(state.failure,undefined);
  assert.equal(state.costs.filter(c=>c.action==='execute').length,3);
  assert.deepEqual(state.selection?.counts,{proposals:2,executed:2,adopted:1});
});

for (const loss of [true,false]) test('match full text cells across deliveries, real loss='+loss, async t=>{
  const {pair}=fixture(t);
  const full='Y9=total;entry1;entry2';
  const shortened='Y9=total';
  let reviews=0;
  const state=await pair(async(req,signal)=>{
    if (req.action==='execute') {
      const cell=req.harness && loss ? shortened : full;
      const view=cell+'\nZ9='+(req.harness?'fixed':'missing');
      return {...await respond(req,signal),files:{'output/review.xlsx':Buffer.from(view).toString('base64')},
        views:{'output/review.xlsx':view}};
    }
    if (req.action==='advise') {
      const {role,data,attemptId}=JSON.parse(req.prompt);
      if (role==='grader') {
        if (!data.checks[0].reference) return advice(attemptId,grade('fail','Z9=missing'));
        reviews++;
        const rows=grade('pass','Z9=fixed');
        Object.assign(rows[1],{status:'fail',beforeQuote:full,quote:shortened,reason:'Lost identifiers'});
        return advice(attemptId,rows);
      }
    }
    return respond(req,signal);
  });
  assert.equal(state.selection?.candidates?.[0].reason,loss?'regressed':'unconfirmed');
  assert.equal(reviews,loss?1:2);
  assert.equal(state.selection?.counts.adopted,0);
});

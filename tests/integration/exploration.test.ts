import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, statSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { validateHarnessResult, type AgentRequest, type ExplorationResult, type EvaluationResult } from '@wombat/protocol';

const hostScript = String.raw`const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const mode = fs.readFileSync(path.join(root,'mode'),'utf8');
if (process.argv[2] === '--version') {
  if(mode==='repeat') fs.appendFileSync(path.join(root,'versions'),'1');
  console.log('codex-cli 0.177.1'); process.exit(0); }
const cwd = process.cwd();
const read = fs.readFileSync(path.join(process.env.CODEX_HOME,'config.toml'),'utf8').includes('wombat_advice_read');
const send = value => console.log(JSON.stringify(value));
const scope = { threadId:'t', turnId:'r' };
const event = (method,params) => send({jsonrpc:'2.0',method,params});
const proposal = (content,evidence) => ({content,evidence,hypothesis:'Include sources',scope:'Monthly reports',counterexample:'Formatting only'});
require('node:readline').createInterface({input:process.stdin}).on('line',line => {
  const {id,method,params} = JSON.parse(line);
  const reply = result => send({jsonrpc:'2.0', id, result});
  if (method === 'initialize') return reply({});
  if (method === 'thread/start') return reply({
    thread:{id:'t',ephemeral:true},cwd,model:params.model,approvalPolicy:'never',instructionSources:[],
    activePermissionProfile:{id:read?'wombat_advice_read':'wombat_trial_write'},
    sandbox:{type:read?'readOnly':'workspaceWrite',networkAccess:false,writableRoots:[cwd],excludeTmpdirEnvVar:true,excludeSlashTmp:true}});
  if (method !== 'turn/start') return;
  reply({turn:{id:'r'}});
  const text = params.input[0].text;
  const log = body => fs.appendFileSync(path.join(root,'events'),JSON.stringify({cwd,...body})+'\n');
  let answer = 'I ran all checks and included sources.';
  if (!read) {
    const current = fs.readFileSync(mode === 'monthly' ? '.agents/skills/monthly/SKILL.md' : 'AGENTS.md','utf8');
    const personal=path.join(process.env.CODEX_HOME,'AGENTS.md');
    log({role:'executor',text,current,files:fs.readdirSync(cwd),personal:fs.existsSync(personal)?fs.readFileSync(personal,'utf8'):undefined});
    const body = /combined|later/.test(current) ? 'Short' : 'Monthly figures';
    const appendix = (mode === 'monthly' ? !current.includes('- Check sources') : current === 'original') ? '' : '\nSources ledger';
    fs.writeFileSync('report.txt',body + appendix + (mode === 'identity' ? '\nAuthor: Person' : ''));
    if (mode === 'missing') event('item/started',{...scope,item:{type:'commandExecution',id:'tool',cwd,command:'verify'}});
  } else {
    const {role,data,attemptId} = JSON.parse(text);
    log({role,data,attemptId,files:fs.readdirSync(cwd)});
    if (mode === 'pause-' + role) return;
    let result;
    if (role === 'grader') {
      if (mode === 'timeout') return;
      result = data.checks.map(({id,text}) => ({
        id, status:text.includes(id === 'appendix'?'Sources':'Monthly')?'pass':'fail',
        quote:mode === 'invalid' && id === 'appendix'?'from another trial':text.split('\n')[0],reason:'Inspected the report',gap:'Check dates next time'}));
    }
    if (role === 'comparator') result = data.dimensions.map(dimension => ({dimension,
      preference:data.A.includes('Sources')?'A':'B',quoteA:data.A.split('\n')[0],quoteB:data.B.split('\n')[0],reason:'Clearer'}));
    if (role === 'proposer') result = proposal((data.current === 'original'?'':'later ') + data.direction,data.evidence[0].id);
    if (role === 'proposer' && mode === 'monthly') {
      const training = data.task.includes('January');
      const practice = data.lessons?.find(item => item.topic === 'sources')?.practice;
      const content = data.current + (training ? '- Check sources\n' : 'Review totals\n' + (practice ? practice + '\n' : ''));
      result = proposal(content,data.evidence[0].id);
    }
    if (role === 'composer') result = {choice:'combine',reason:'Check both',proposal:proposal(mode === 'two-changes' ? 'line one\nline two' : 'combined','appendix')};
    if (role === 'reflector') result = {observation:'Sources requested',evidence:data.evidence[0].id,hypothesis:'Possible omission',nextTest:'Next month',limitation:'One report'};
    if (role === 'drafter'&&Array.isArray(data.evidence)) result={title:'Monthly activation',probes:['positive','negative','explicit'].map((kind,i)=>({
      id:'check'+i,prompt:'Request '+i,kind,split:i===1?'holdout':'development'}))};
    else if (role === 'drafter') result = {title:'Report',prompt:'Write a report',files:['ledger.txt'],
      criteria:[{id:'a',purpose:'preserve',kind:'artifact',path:'report.txt'},{id:'b',purpose:'improve',kind:'artifact',path:'summary.txt'}]};
    answer = JSON.stringify({attemptId,result});
    if (role === 'agent') {
      const lastDraft=data.history.slice().reverse().find(t=>t.steps.includes('case_draft')&&t.reply);
      const action=mode==='use-draft'?{action:'case_save',project:data.project,...JSON.parse(lastDraft.reply).draft,origin:'draft'}:
        mode==='use-receipt'?{action:'change_undo',receiptId:data.pins.receiptId}:mode==='repeat'?{action:'case_list',project:data.project}:mode==='error'?{action:'agent_sessions',project:data.project}:
        data.input==='check'?(data.observations.length?undefined:{action:'check',project:data.project}):
        mode.startsWith('{')?JSON.parse(mode):undefined;
      answer=JSON.stringify({reply:'Ready',action});
    }
  }
  if(mode!=='no-usage') event('thread/tokenUsage/updated',{...scope,tokenUsage:{total:{inputTokens:23,outputTokens:4,totalTokens:27}}});
  event('item/completed',{...scope,item:{type:'agentMessage',id:'a',text:answer}});
  event('turn/completed',{threadId:'t',turn:{id:'r',status:'completed'}});
});`;

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-explore-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const installed = path.join(root,'installed'), project = path.join(root,'project'), data = path.join(root,'data');
  const host = path.join(root, 'agent.cjs');
  mkdirSync(installed);
  mkdirSync(project);
  for (const file of readdirSync('dist').filter(name => /^wombat(?:-.*)?\.js$/.test(name) || name === 'skill')) {
    cpSync(path.join('dist',file),path.join(installed,file),{ recursive:true });
  }
  writeFileSync(host, hostScript);
  const mode = (value: string) => writeFileSync(path.join(root,'mode'),value);
  mode('ok');
  const target = path.join(project,'AGENTS.md');
  writeFileSync(target,'original');
  writeFileSync(path.join(project,'correction.md'),'Private unrelated text\nInclude the appendix.\n');
  writeFileSync(path.join(project,'ledger.txt'),'Frozen values');
  const log = path.join(root, 'events');
  const events = () => existsSync(log) ? readFileSync(log,'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  const cli = [path.join(installed,'wombat.js'),'system','call','--json'];
  const env = { ...process.env, HOME:root, USERPROFILE:root, WOMBAT_CODEX_BIN: host, WOMBAT_DATA_HOME: data };
  const call = (params: AgentRequest['params'], error?: string) => {
    const child = spawnSync(process.execPath,cli,{
      cwd: project, env,
      input: JSON.stringify({method:'harness',params}), timeout: 40000, encoding:'utf8',
    });
    assert.ifError(child.error);
    const result = JSON.parse(child.stdout);
    if (error) assert.equal(result.error?.code,error,child.stdout);
    else { assert.equal(child.status,0,child.stdout + child.stderr); assert.ok(validateHarnessResult(result)); }
    return result;
  };
  const spec: Extract<AgentRequest['params'], { mode: 'baseline' }> = {
    action: 'evaluation_plan', mode:'baseline', project, target:'AGENTS.md', model:'fixture', host:'codex',
    source:{path:'correction.md',line:2}, prompt:'Prepare a monthly report.', files:['ledger.txt'],
    trialTimeoutMs:4000, runTimeoutMs:25000,
    criteria:[
      {kind:'content',purpose:'improve',id:'appendix',path:'report.txt',rubric:'Cite the ledger'},
      {kind:'content',purpose:'preserve',id:'body',path:'report.txt',rubric:'Preserve monthly figures'},
      {kind:'artifact',purpose:'preserve',id:'file',path:'report.txt'},
    ],
    blind:{path:'report.txt',dimensions:['Clarity']},
    exploration:{goal:'Add sources',preserve:'Keep body',directions:['invariant','domain-specific'],maxRounds:2,maxSessions:40,timeoutMs:100000},
  };
  const observe = () => {
    const { plan } = call(spec) as EvaluationResult;
    assert.equal(plan.specs.length,1);
    const { run } = call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'base'}) as EvaluationResult;
    assert.equal(run?.status,'completed',JSON.stringify(run));
    return run!;
  };
  return {call,observe,events,mode,spec,target,project,data,cli,env};
}

test('installed CLI independently proposes, compares, retests a combination and retains prior qualifying revisions', t => {
  const {call,observe,events,target,project,data} = setup(t);
  const baseline = observe().baseline!;
  const request = { action:'exploration_run' as const,baseline,requestId:'first' };
  const result = call(request) as ExplorationResult;
  const [first,second,combined] = result.rounds[0].candidates;
  assert.deepEqual(result.rounds[0].candidates.map(item => item.reason),['improved','improved','regressed'],JSON.stringify(result));
  assert.deepEqual(result.recommended,[first.verification,second.verification]);
  assert.deepEqual(call(request),result);
  assert.deepEqual(call({action:'exploration_status',baseline}),result);
  const page=call({action:'report_render',project,baseline});
  assert.ok(readFileSync(page.reportPath,'utf8').includes(first.verification!.trialId));
  const turns = events();
  assert.equal(turns.length,result.sessions);
  assert.equal(new Set(turns.map(turn => turn.cwd)).size,turns.length);
  assert.deepEqual(turns.filter(turn => turn.role === 'executor').map(turn => turn.current),['original','invariant','domain-specific','combined']);
  for (const turn of turns) {
    if (turn.role === 'executor') {
      assert.equal(turn.text,'Prepare a monthly report.');
      assert.deepEqual(turn.files,['AGENTS.md','ledger.txt']);
    } else assert.deepEqual(turn.files,[]);
    if (turn.role === 'proposer') {
      assert.equal(turn.data.current,'original');
      assert.ok(!JSON.stringify(turn.data).includes('Private unrelated'));
      assert.ok(!JSON.stringify(turn.data).includes(turn.data.direction === 'invariant'?'domain-specific':'invariant'));
    }
    if (turn.role === 'grader') {
      assert.equal(turn.data.checks.length,2);
      assert.deepEqual(Object.keys(turn.data),['task','checks']);
    }
    if (turn.role === 'comparator') assert.deepEqual(Object.keys(turn.data),['task','dimensions','A','B']);
  }
  assert.equal(turns.filter(turn => turn.role === 'grader').length,4);
  assert.equal(turns.filter(turn => turn.role === 'comparator').length,3);
  const combinedRun = call({action:'evaluation_status',evaluationId:combined.evaluationId!}).run;
  assert.equal(combinedRun.blind.results[0].favored,'candidate');
  assert.ok(existsSync(path.join(data,'blind-reviews-v1',combinedRun.blind.seal + '.json')));
  assert.equal(combinedRun.trials[0].criteria[0].gap,'Check dates next time');
  assert.equal(combinedRun.comparisons[1].outcome,'regressed');
  const review = (item: typeof first) => call({action:'change_review',changeId:item.changeId});
  assert.deepEqual(review(combined).parents,[first,second].map(({changeId,revision}) => ({changeId,revision})));
  const apply = {action:'change_apply' as const,changeId:first.changeId,revision:first.revision,activationVersion:1};
  call(apply,'CHANGE_UNVERIFIED');
  call({...apply,verification:second.verification},'CHANGE_UNVERIFIED');
  call({...apply,changeId:combined.changeId,revision:combined.revision,verification:combined.verification},'CHANGE_UNVERIFIED');
  const next = {...request,requestId:'second',reason:'Test a narrower rule',startFrom:first.verification};
  call({...next,startFrom:combined.verification},'INVALID_ARGUMENT');
  const later = call(next) as ExplorationResult;
  assert.equal(later.reason,'RETAIN_EARLIER');
  assert.deepEqual(later.recommended,result.recommended);
  assert.equal(events().filter(turn => turn.role === 'proposer').at(-1).data.current,'invariant');
  assert.equal(readFileSync(target,'utf8'),'original');
  assert.ok(!existsSync(path.join(project,'report.txt')));
  const revised = call({action:'propose',changeId:first.changeId,activationVersion:1,content:'another draft'});
  const back = {action:'change_reselect' as const,changeId:first.changeId,revision:first.revision,verification:first.verification,
    activationVersion:revised.activationVersion,reason:'Return to tested revision',requestId:'restore'};
  const selected = call(back);
  assert.deepEqual(call(back),selected);
  call({...apply,verification:first.verification},'CHANGE_CONFLICT');
  const applied = call({...apply,verification:first.verification,activationVersion:selected.activationVersion});
  assert.equal(readFileSync(target,'utf8'),'invariant');
  call({action:'change_undo',receiptId:applied.receiptId});
  assert.equal(readFileSync(target,'utf8'),'original');
  assert.equal(call({action:'reflection',verification:first.verification!}).proposal.evidence,'appendix');
});

test('a correction alone invokes only reflection and a single supported direction skips composition', t => {
  const {call,observe,spec,events,mode,project} = setup(t);
  call({...spec,files:['correction.md']},'INVALID_ARGUMENT');
  const reflected = call({action:'reflection',project,model:spec.model,host:spec.host,source:spec.source!});
  assert.equal(reflected.proposal.evidence,'correction');
  assert.equal(reflected.source.line,2);
  assert.deepEqual(events().map(item => item.role),['reflector']);
  spec.exploration!.directions = ['domain-specific'];
  mode('identity');
  const baseline = observe().baseline!;
  const result = call({action:'exploration_run',baseline,requestId:'one'});
  assert.equal(result.recommended.length,1);
  const trial = call({action:'evaluation_status',evaluationId:result.recommended[0].evaluationId});
  assert.equal(trial.run.blind.gap,'ANONYMITY_UNAVAILABLE');
  assert.ok(!events().some(item => item.role === 'comparator' || item.role === 'composer'));
  const candidate = result.rounds[0].candidates[0];
  writeFileSync(trial.run.trials[0].artifacts[0].storedPath,'tampered');
  call({action:'change_apply',changeId:candidate.changeId,revision:candidate.revision,
    activationVersion:1,verification:candidate.verification},'CHANGE_UNVERIFIED');
  call({action:'reflection',verification:candidate.verification},'INVALID_ARGUMENT');
});

test('missing events and invalid content citations cannot produce a recommendation', t => {
  const {call,observe,spec,events,mode} = setup(t);
  spec.criteria.push({kind:'command',purpose:'preserve',command:'verify',id:'completion'});
  mode('missing');
  const baseline = observe().baseline!;
  const result = call({action:'exploration_run',baseline,requestId:'missing'});
  assert.deepEqual(result.recommended,[]);
  assert.equal(result.reason,'RETAIN_BASELINE');
  assert.equal(result.rounds[0].candidates.length,2);
  assert.ok(!events().some(item => item.role === 'composer'));
  mode('invalid');
  const run = observe();
  assert.equal(run.trials[0].criteria[0].status,'unconfirmed');
  assert.equal(run.trials[0].criteria[1].status,'pass');
  assert.equal(run.trials[0].criteria[2].status,'pass');
  const [a,b] = run.trials[0].attempts!;
  assert.notEqual(a.attemptId,b.attemptId);
  assert.equal(a.inputSha256,b.inputSha256);
  assert.equal(b.reason,'ROLE_INVALID_OUTPUT');
});

test('role timeouts keep deterministic results and session caps prevent further work', t => {
  const {call,observe,spec,mode,events} = setup(t);
  mode('timeout');
  spec.trialTimeoutMs = 1400;
  spec.exploration!.maxSessions = 4;
  const run = observe();
  assert.equal(run.trials[0].attempts?.at(-1)?.reason,'ROLE_TIMEOUT');
  assert.equal(run.trials[0].criteria[2].status,'pass');
  mode('ok');
  const result = call({action:'exploration_run',baseline:run.baseline!,requestId:'limit'});
  assert.equal(result.sessions,4);
  assert.equal(result.reason,'SESSION_LIMIT');
  assert.equal(events().length,4);
  assert.deepEqual(result.recommended,[]);
});


function comparisonFields(spec: ReturnType<typeof setup>['spec']) {
  const {mode,exploration,target,project,...fields} = spec;
  return fields;
}

async function interrupt(t: TestContext, fixture: ReturnType<typeof setup>, params: AgentRequest['params'],
  role: string, signal: NodeJS.Signals, beforeInterrupt?: () => void) {
  const {events,cli,env,project,mode} = fixture;
  const offset = events().length;
  mode('pause-' + role);
  const worker = spawn(process.execPath,cli,{ cwd:project, env, timeout:20000 });
  const done = new Promise<void>((resolve,reject) => {
    worker.once('close',() => resolve());
    worker.once('error',reject);
  });
  t.after(() => { if (worker.exitCode === null && !worker.killed) worker.kill(); });
  worker.stdin.end(JSON.stringify({method:'harness',params}));
  const deadline = Date.now() + 10000;
  while (events().at(-1)?.role !== role || events().length <= offset) {
    assert.ok(Date.now() < deadline,'Timed out waiting for ' + role);
    await pause(25);
  }
  beforeInterrupt?.();
  worker.kill(signal);
  await done;
  mode('ok');
}

test('exploration immediately releases a dead worker and keeps the interrupted request idempotent', async t => {
  const fixture = setup(t);
  const {call,observe,events} = fixture;
  const baseline = observe().baseline!;
  const start = {action:'exploration_run' as const,baseline,requestId:'lost'};
  await interrupt(t,fixture,start,'proposer','SIGKILL',() => {
    assert.equal(call({action:'exploration_status',baseline}).status,'running');
    call({...start,requestId:'concurrent'},'CHANGE_CONFLICT');
  });
  const status = call({action:'exploration_status',baseline});
  assert.equal(status.status,'ready');
  assert.equal(status.rounds[0].gaps.at(-1),'EXPLORATION_WORKER_LOST');
  assert.deepEqual(call(start),status);
  assert.equal(events().length,3);
  const next = call({...start,requestId:'replacement'});
  assert.equal(next.rounds.length,2);
  assert.ok(next.rounds[1].candidates.length);
  assert.ok(next.sessions > status.sessions);
});

for (const role of ['grader','comparator']) {
  test('twice interrupted ' + role + ' resumes without re-executing archived trials', async t => {
    const fixture = setup(t);
    const {call,spec,events,project} = fixture;
    spec.trialTimeoutMs = 10000;
    const plan = role === 'grader' ? call(spec).plan : (() => {
      const change = call({action:'propose',project,path:'.agents/skills/test/SKILL.md',content:'Check',goal:'Verify',expectedSha256:null});
      return call({...comparisonFields(spec),files:['AGENTS.md'],changeId:change.changeId,revision:change.revision}).plan;
    })();
    const evaluationId = plan.evaluationId;
    await interrupt(t,fixture,{action:'evaluation_run',evaluationId,requestId:'start'},role,'SIGTERM');
    const interrupted = call({action:'evaluation_status',evaluationId}).run;
    assert.equal(interrupted.trials[0].status,'completed');
    const resume = {action:'evaluation_resume' as const,evaluationId,runId:interrupted.runId,requestId:'resume'};
    await interrupt(t,fixture,resume,role,'SIGTERM');
    const resumed = call({...resume,requestId:'again'}).run;
    assert.equal(resumed.status,'completed');
    assert.deepEqual(resumed.reusedTrialIds,interrupted.trials.map((trial:{trialId:string}) => trial.trialId));
    const attempts = events().filter(item => item.role === role);
    assert.equal(new Set(attempts.map(item => item.attemptId)).size,3);
    assert.equal(events().filter(item => item.role === 'executor').length,interrupted.trials.length);
    if (role === 'grader') {
      assert.equal(resumed.trials[0].criteria[0].status,'fail');
      assert.deepEqual(attempts[2].data,attempts[0].data);
    } else assert.ok(resumed.blind.seal);
    if (process.platform !== 'win32') {
      const history = role === 'grader' ? resumed.trials[0].attempts : resumed.attempts;
      assert.deepEqual(history.map((item:{reason?:string}) => item.reason),['CANCELLED','CANCELLED',undefined]);
    }
  });
}

test('a reflection directory linked into the workspace blocks planning', t => {
  const {call,spec,project,data} = setup(t);
  mkdirSync(data,{recursive:true});
  symlinkSync(project,path.join(data,'reflections-v1'),'junction');
  call(spec,'INVALID_ARGUMENT');
});

test('workspace conventions need independent confirmation, preserve frozen revisions and suspend on dependency drift', t => {
  const { call, project, spec, data } = setup(t);
  const scope = { project, host: spec.host, target:spec.target, taskKey:'monthly' };
  const draft = { action:'lesson_propose' as const, ...scope, topic:'body', practice:'Keep totals',
    counterexample:'Formatting only', invalidWhen:'Policy changes', dependencies:['ledger.txt'], source:spec.source!,
    criterion:{ kind:'artifact' as const, path:'report.txt', purpose:'preserve' as const, id:'delivered' } };
  const ref = ({lessonId,revision}: {lessonId:string;revision:string}) => ({lessonId,revision});
  for (const criterion of [
    {...draft.criterion,path:'../outside.txt'}, {...draft.criterion,path:'agents.MD'},
    {...draft.criterion,id:' '}, {...draft.criterion,kind:'content' as const,rubric:'   '},
    ...['  ','run\nagain'].map(command => ({kind:'command' as const,id:'check',purpose:'preserve' as const,command})),
  ]) call({...draft,criterion},'INVALID_ARGUMENT');
  const proposed = call(draft).lessons[0];
  const lesson = ref(proposed);
  const query = { action:'lesson_query' as const,...scope };
  assert.equal(proposed.status,'pending');
  assert.equal(call(query).lessons.length,0);
  const next = {...spec,taskKey:scope.taskKey,lessons:[lesson]};
  call(next,'LESSON_UNAVAILABLE');
  const confirm = { action:'lesson_confirm' as const,project,lesson };
  call({...confirm,lesson:{ ...lesson, revision:'0'.repeat(64) }},'LESSON_UNAVAILABLE');
  assert.equal(call(confirm).lessons[0].status,'confirmed');
  assert.deepEqual(call(query).lessons.map(ref),[lesson]);
  assert.equal(call({...query,taskKey:'format'}).lessons.length,0);
  assert.equal(call({...query,host:'dsh'}).lessons.length,0);
  call({...next,taskKey:'format'},'LESSON_UNAVAILABLE');
  const other = path.join(project,'subproject');
  mkdirSync(other);
  call({...confirm,project:other},'LESSON_UNAVAILABLE');
  const {plan} = call(next);
  assert.equal(plan.criteria.at(-1).id,'delivered');
  assert.equal(plan.lessonUses[0].effect,'criterion');
  assert.deepEqual(call({...next,criteria:plan.criteria}).plan.lessonUses,[]);
  const revised = ref(call({...draft,previous:lesson,practice:'Keep all totals'}).lessons[0]);
  assert.deepEqual(call(query).lessons.map(ref),[lesson]);
  call({...confirm,lesson:revised});
  call(next,'LESSON_UNAVAILABLE');
  const {run} = call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'frozen'});
  assert.equal(run.status,'completed');
  const frozen = call({action:'evaluation_status',evaluationId:plan.evaluationId});
  assert.deepEqual(frozen.plan.lessons,[lesson]);
  const alternative = ref(call({...draft,practice:'Omit totals'}).lessons[0]);
  call({...confirm,lesson:alternative});
  assert.deepEqual(call(query).conflicts,['body']);
  call({...next,lessons:[revised,alternative]},'LESSON_UNAVAILABLE');
  call({action:'lesson_suspend',project,lesson:alternative,reason:'Conflicting practice'});
  assert.deepEqual(call(query).conflicts,[]);
  const ready = call({...next,lessons:[revised]}).plan;
  writeFileSync(path.join(project,'ledger.txt'),'new dependency');
  call({action:'evaluation_run',evaluationId:ready.evaluationId,requestId:'stale'},'CHANGE_CONFLICT');
  assert.equal(call(query).lessons.length,0);
  assert.equal(call({action:'lesson_review',project,lesson:revised}).lessons[0].status,'suspended');
  const dir = path.join(data,'lessons-v1');
  const file = path.join(dir,readdirSync(dir)[0]);
  const unsupported = JSON.stringify({...JSON.parse(readFileSync(file,'utf8')),version:99});
  writeFileSync(file,unsupported);
  call(query,'INVALID_RECORD');
  assert.equal(readFileSync(file,'utf8'),unsupported);
});

test('monthly Skill component flows into a separate holdout, stays out of unrelated tasks and expires after undo', t => {
  const {call,spec,observe,mode,project,events} = setup(t);
  mode('monthly');
  spec.target = '.agents/skills/monthly/SKILL.md';
  const skill = path.join(project,spec.target);
  mkdirSync(path.dirname(skill),{recursive:true});
  const original = '---\nname: monthly\ndescription: Prepare a monthly report.\n---\nKeep monthly figures.\n';
  writeFileSync(skill,original);
  spec.taskKey = 'monthly';
  spec.prompt = 'Prepare January report.';
  spec.exploration!.directions = ['domain-specific'];
  const scope = {project,host:spec.host,target:spec.target,taskKey:spec.taskKey};
  const query = {action:'lesson_query' as const,...scope};
  const common = {action:'lesson_propose' as const,...scope,counterexample:'Formatting only',invalidWhen:'Ledger is unavailable'};
  const confirm = (lesson:{lessonId:string;revision:string}) => call({action:'lesson_confirm',project,lesson});
  const ref = ({lessonId,revision}: {lessonId:string;revision:string}) => ({lessonId,revision});
  const explore = () => {
    const baseline = observe().baseline!;
    const report = call({action:'exploration_run',baseline,requestId:'round'});
    assert.equal(report.rounds[0].candidates.length,1,JSON.stringify(report));
    return report.rounds[0].candidates[0];
  };
  const first = explore();
  const verification = first.verification;
  const analysis = call({action:'reflection',verification,feedback:'This candidate was not adopted.'});
  assert.equal(analysis.attribution.components[0].effect,'helpful');
  assert.equal(analysis.attribution.observations[0].before.status,'fail');
  assert.deepEqual(call({action:'reflection_review',reflectionId:analysis.reflectionId}),analysis);
  const observed = call({...common,verification,reflectionId:analysis.reflectionId,criterionId:'appendix',practice:'Check sources',topic:'sources'}).lessons[0];
  assert.equal(observed.basis,'observation');
  assert.equal(observed.component.line,6);
  const lesson = ref(observed);
  confirm(lesson);
  const convention = ref(call({...common,practice:'Include the appendix.',topic:'policy',source:spec.source!,
    criterion:{kind:'artifact',purpose:'preserve',id:'written',path:'report.txt'}}).lessons[0]);
  confirm(convention);
  assert.deepEqual(call({...query,basis:'observation'}).lessons.map(ref),[lesson]);
  assert.deepEqual(call({...query,basis:'convention'}).lessons.map(ref),[convention]);
  spec.prompt = 'Prepare February report.';
  writeFileSync(path.join(project,'ledger.txt'),'Independent February figures');
  const control = explore();
  assert.equal(control.eligible,false);
  spec.lessons = [lesson];
  call({...spec,model:'another-model'},'LESSON_UNAVAILABLE');
  const treatment = explore();
  call({action:'reflection',verification:treatment.verification,alternatives:[verification]},'INVALID_ARGUMENT');
  assert.equal(treatment.eligible,true);
  const checked = call({action:'evaluation_status',evaluationId:treatment.evaluationId});
  assert.equal(checked.plan.lessonUses[0].sha256,observed.component.sha256);
  assert.equal(checked.plan.lessonUses[0].effect,'component');
  assert.deepEqual(call({action:'change_review',changeId:treatment.changeId}).lessonUses,checked.plan.lessonUses);
  const comparison = {action:'lesson_holdout' as const,project,lesson,control:control.verification,treatment:treatment.verification};
  call({...comparison,control:verification},'INVALID_ARGUMENT');
  const holdout = call(comparison);
  assert.equal(holdout.impact,'improved',JSON.stringify(holdout));
  assert.equal(holdout.lessons[0].basis,'holdout');
  assert.equal(holdout.lessons[0].status,'pending');
  assert.equal(call({...query,basis:'holdout'}).lessons.length,0);
  const promoted = ref(holdout.lessons[0]);
  confirm(promoted);
  spec.lessons = [convention,promoted];
  const together = explore();
  const verified = call({action:'evaluation_status',evaluationId:together.evaluationId});
  assert.deepEqual(verified.plan.lessonUses.map((item:{effect:string}) => item.effect),['criterion','component']);
  assert.equal(call({...query,taskKey:'format'}).lessons.length,0);
  assert.ok(events().filter(row => row.role === 'grader').every(row => !row.data.lessons));
  const apply = {action:'change_apply' as const,changeId:together.changeId,revision:together.revision,
    verification:together.verification,activationVersion:1};
  const receiptId = call(apply).receiptId;
  assert.deepEqual(call({...query,basis:'holdout'}).lessons.map(ref),[promoted]);
  const recheck = {action:'change_recheck' as const,receiptId};
  assert.deepEqual(call(recheck).verification,together.verification);
  const applied = readFileSync(skill,'utf8');
  assert.match(applied,/- Check sources/);
  writeFileSync(skill,applied+'My edits');
  call(recheck,'CHANGE_CONFLICT');
  call({action:'change_undo',receiptId},'CHANGE_CONFLICT');
  assert.equal(readFileSync(skill,'utf8'),applied+'My edits');
  writeFileSync(skill,applied);
  call({action:'change_undo',receiptId});
  assert.equal(readFileSync(skill,'utf8'),original);
  writeFileSync(path.join(project,'ledger.txt'),'Frozen values');
  const originalReceipt = call({action:'change_apply',changeId:first.changeId,revision:first.revision,verification,activationVersion:1});
  call({action:'change_undo',receiptId:originalReceipt.receiptId});
  assert.equal(call({action:'lesson_review',project,lesson:promoted}).lessons[0].status,'suspended');
});

test('direct plans track exact practice and component use, including a holdout after application', t => {
  const {call,spec,project,mode} = setup(t);
  mode('monthly');
  const target = '.agents/skills/monthly/SKILL.md';
  const original = '---\nname: monthly\ndescription: Monthly reports\n---\nKeep figures.\n';
  mkdirSync(path.dirname(path.join(project,target)),{recursive:true});
  writeFileSync(path.join(project,target),original);
  const scope = {project,host:spec.host,target,taskKey:'monthly'};
  const fields = comparisonFields(spec);
  const evaluate = (extra:string,lessons?:{lessonId:string;revision:string}[]) => {
    const change = call({action:'propose',project,path:target,content:original+extra,goal:'Sources',
      expectedSha256:createHash('sha256').update(original).digest('hex')});
    const {plan} = call({...fields,taskKey:scope.taskKey,lessons,changeId:change.changeId,revision:change.revision});
    const {run} = call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'run'});
    assert.equal(run.status,'completed');
    return {change,plan,verification:run.candidate};
  };
  const proposal = {action:'lesson_propose' as const,...scope,topic:'sources',practice:'Check sources',
    counterexample:'Formatting',invalidWhen:'Missing ledger'};
  const confirm = ({lessonId,revision}:{lessonId:string;revision:string}) => {
    const lesson = {lessonId,revision};
    call({action:'lesson_confirm',project,lesson});
    return lesson;
  };
  const first = evaluate('- Check sources\n');
  const lesson = confirm(call({...proposal,verification:first.verification,criterionId:'appendix'}).lessons[0]);
  const practice = confirm(call({...proposal,topic:'policy',practice:'Review totals',source:spec.source!}).lessons[0]);
  writeFileSync(path.join(project,'ledger.txt'),'New February material');
  const control = evaluate('Review totals\n');
  const both = evaluate('Review totals\n- Check sources\n',[practice,lesson]);
  assert.deepEqual(both.plan.lessonUses.map((item:{effect:string}) => item.effect),['practice','component']);
  const treatment = evaluate('Review totals\n- Check sources\n',[lesson]);
  const {changeId,revision,activationVersion} = treatment.change;
  const {receiptId} = call({action:'change_apply',changeId,revision,activationVersion,verification:treatment.verification});
  const query = {action:'lesson_query' as const,...scope};
  assert.equal(call({...query,basis:'observation'}).lessons.length,1);
  const report = call({action:'lesson_holdout',project,lesson,control:control.verification,treatment:treatment.verification});
  assert.equal(report.impact,'improved');
  const promoted = confirm(report.lessons[0]);
  assert.equal(call({...query,basis:'holdout'}).lessons.length,1);
  call({action:'change_undo',receiptId});
  assert.equal(call({action:'lesson_review',project,lesson:promoted}).lessons[0].status,'suspended');
});

test('a winning combination supports joint observations while a rejected isolated improvement can inform a lesson', t => {
  const {call,spec,mode,project,observe} = setup(t);
  mode('two-changes');
  const baseline = observe().baseline!;
  const report = call({ action:'exploration_run', baseline, requestId:'combine' });
  const [first, second, combined] = report.rounds[0].candidates;
  assert.ok(combined.eligible);
  const reflection = call({action:'reflection',verification:combined.verification,
    alternatives:[first.verification,second.verification],feedback:'Selected the combination.'});
  assert.equal(reflection.attribution.isolated,false);
  assert.equal(reflection.gap,'NO_ISOLATED_EFFECT');
  assert.equal(reflection.proposal,undefined);
  assert.deepEqual(reflection.attribution.components.map((row:{effect:string}) => row.effect),['unattributed','unattributed']);
  assert.equal(reflection.alternatives[0].components[0].effect,'helpful');
  const params = {action:'lesson_propose' as const,project,target:spec.target,host:spec.host,taskKey:'monthly',topic:'appendix',
    practice:'Include an appendix',counterexample:'Formatting',invalidWhen:'Inputs unavailable',criterionId:'appendix',
    reflectionId:reflection.reflectionId};
  assert.equal(call({...params,verification:combined.verification}).gap,'NO_ISOLATED_IMPROVEMENT');
  const draft = call({...params,verification:first.verification}).lessons[0];
  assert.equal(draft.status,'pending');
  assert.deepEqual(draft.verification,first.verification);
  assert.equal(call({action:'reflection_review',reflectionId:reflection.reflectionId}).alternatives.length,2);
});

test('Claude Code isolates explicit text, validates session identities and refuses command evidence', t => {
  const {call,spec,env,project,mode} = setup(t);
  const script = path.join(path.dirname(project),'claude.cjs');
  writeFileSync(script, String.raw`const fs=require('node:fs');
const path=require('node:path');
const args=process.argv.slice(2);
if(args.includes('--version')) { console.log('2.1.177 (Claude Code)'); process.exit(0); }
const cwd=process.cwd();
const mode=fs.readFileSync(path.join(__dirname,'mode'),'utf8');
const session_id=args[args.indexOf('--session-id')+1];
const model=args[args.indexOf('--model')+1];
if(!args.includes('--bare') || !args.includes('--no-session-persistence') || args[args.indexOf('--tools')+1]!=='' ||
    fs.readdirSync(cwd).length || process.env.OPENAI_API_KEY) process.exit(3);
const emit=body=>console.log(JSON.stringify({session_id,...body}));
let input='';
process.stdin.on('data', b=>{input+=b});
process.stdin.on('end',()=>{
  const request=JSON.parse(input);
  if (request.files?.some(f=>f.path==='sample.txt')) fs.writeFileSync(path.join(__dirname,'size'),String(Buffer.byteLength(input)));
  if (request.criteria || request.files?.some(f=>f.path==='correction.md')) process.exit(4);
  const text=request.role==='grader'?JSON.stringify({attemptId:request.attemptId,result:request.data.checks.map(check=>({
    id:check.id,status:check.text.includes('appendix')?'pass':'fail',reason:'Read report',quote:check.text,gap:null
  }))}):request.files.some(f=>f.text.includes('Add sources'))?'Headline with appendix':'Headline';
  emit({type:'system',subtype:'init',model,cwd,claude_code_version:'2.1.177',permissionMode:'dontAsk',tools:mode==='tools'?['Read']:[],
    mcp_servers:[],skills:[],plugins:[],slash_commands:[]});
  emit({type:'assistant',message:{model,content:[{type:'text',text}]}});
  emit({type:'result',subtype:'success',is_error:false,num_turns:1,result:text,stop_reason:'end_turn',
    usage:{input_tokens:17,output_tokens:9,cache_read_input_tokens:8},
    session_id:mode==='cross'?'another':session_id});
});`);
  Object.assign(env,{WOMBAT_CLAUDE_BIN:script,ANTHROPIC_API_KEY:'synthetic',ANTHROPIC_BASE_URL:'http://127.0.0.1:1'});
  const candidate = call({action:'propose',project,path:'.claude/skills/monthly/SKILL.md',content:'Add sources',expectedSha256:null,goal:'Sources'});
  const task = {action:'evaluation_plan' as const,changeId:candidate.changeId,revision:candidate.revision,host:'claude-code' as const,
    model:'claude-sonnet-4-6',prompt:spec.prompt,source:spec.source,criteria:[
      {id:'appendix',kind:'content' as const,path:'answer.txt',purpose:'improve' as const,rubric:'Include sources'},
      {id:'report',kind:'artifact' as const,path:'answer.txt',purpose:'preserve' as const},
    ]};
  assert.equal(call({...task,host:'codex'}).plan.capabilityGap,'HOST_LAYOUT_MISMATCH');
  assert.equal(call({...task,criteria:[{kind:'command',purpose:'improve',command:'verify',id:'cmd'}]}).plan.capabilityGap,'TEXT_DELIVERY_ONLY');
  const sample = path.join(project,'sample.txt');
  const textPlan = {...task,files:['sample.txt']};
  for (const bytes of [Buffer.from([0xff]),Buffer.from([0]),Buffer.alloc(256 * 1024 + 1,65),
    Buffer.alloc(140 * 1024,34)]) {
    writeFileSync(sample,bytes);
    const blocked = call(textPlan).plan;
    assert.equal(blocked.status,'blocked');
    assert.equal(blocked.capabilityGap,'TEXT_INPUT_UNSUPPORTED');
  }
  writeFileSync(sample,'Regular UTF-8 text 正文');
  // Measure the actual candidate envelope, then fill the sample to the exact request limit.
  const probe = call(textPlan).plan;
  assert.equal(probe.status,'ready');
  const probeRun = call({action:'evaluation_run',evaluationId:probe.evaluationId,requestId:'probe'}).run;
  assert.equal(probeRun.status,'completed');
  const size = Number(readFileSync(path.join(path.dirname(script),'size'),'utf8'));
  const remaining = 256 * 1024 - size;
  const padding = 'A'.repeat(remaining);
  writeFileSync(sample,'Regular UTF-8 text 正文' + padding);
  const exact = call(textPlan).plan;
  assert.equal(exact.status,'ready');
  assert.equal(call({action:'evaluation_run',evaluationId:exact.evaluationId,requestId:'exact'}).run.status,'completed');
  assert.equal(Number(readFileSync(path.join(path.dirname(script),'size'),'utf8')),256 * 1024);
  writeFileSync(sample,'Regular UTF-8 text 正文' + padding + 'A');
  assert.equal(call(textPlan).plan.capabilityGap,'TEXT_INPUT_UNSUPPORTED');
  writeFileSync(sample,'A'.repeat(130 * 1024));
  writeFileSync(path.join(project,'more.txt'),'B'.repeat(130 * 1024));
  assert.equal(call({...textPlan,files:['sample.txt','more.txt']}).plan.capabilityGap,'TEXT_INPUT_UNSUPPORTED');
  const {plan} = call(task);
  const run = call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'claude'}).run;
  assert.deepEqual(run.comparisons.map((item:{outcome:string}) => item.outcome),['improved','preserved']);
  assert.notEqual(run.trials[0].threadId,run.trials[1].threadId);
  assert.deepEqual(run.usage.execution,{status:'observed',input:34,output:18,cached:16});
  const page=readFileSync(call({action:'report_render',project,evaluationId:plan.evaluationId}).reportPath,'utf8');
  assert.doesNotMatch(page,/<strong>68<\/strong>|Token 变化|Token change/);
  assert.match(page,/<span>(输入|Input) 34 · (输出|Output) 18 · (缓存|Cached) 16<\/span>/);
  for (const bad of ['tools','cross']) {
    mode(bad);
    const rejected = call({action:'evaluation_rerun',evaluationId:plan.evaluationId,requestId:bad}).run;
    assert.equal(rejected.reason,'ISOLATION_UNCONFIRMED');
    assert.equal(rejected.candidate,undefined);
  }
  writeFileSync(script,readFileSync(script,'utf8')+'\n// changed launcher');
  call({action:'evaluation_rerun',evaluationId:plan.evaluationId,requestId:'changed'},'CHANGE_CONFLICT');
});

test('project Cases bind canonical identity, snapshots, stale paths, revisions and damaged metadata',t=>{
  const {call,project,data,spec,observe}=setup(t);
  const before=readdirSync(project);
  const run=observe();
  const report=call({action:'report_render',project,evaluationId:run.baseline!.evaluationId});
  assert.ok(readFileSync(report.reportPath,'utf8').includes('Monthly figures'));
  assert.equal(run.usage?.execution.total,27);
  assert.equal(run.usage?.overhead.total,27);
  const save={action:'case_save',project,title:'Monthly figures',fromEvaluationId:run.baseline!.evaluationId} as const;
  const {workspace,item}=call(save);
  assert.equal(path.dirname(workspace),path.join(data,'workspaces'));
  assert.equal(item.prompt,spec.prompt);
  const alias=project+'-alias';
  symlinkSync(project,alias);
  assert.equal(call({action:'case_list',project:alias}).workspace,workspace);
  const twin=path.join(data,'twin','project');
  mkdirSync(twin,{recursive:true});
  assert.notEqual(call({action:'case_list',project:twin}).workspace,workspace);
  const frozen=call({...save,inputMode:'frozen_fixture'}).item;
  writeFileSync(path.join(project,'ledger.txt'),'Updated ledger');
  const list=call({action:'case_list',project}).cases;
  assert.deepEqual(list[0].stalePaths,['ledger.txt']);
  assert.equal(list[1].health,'ready');
  const preview=call({action:'suite_plan',project,mode:'regression',host:'codex',model:'fixture'});
  assert.equal(preview.rows[0].reason,'CASE_STALE');
  const batch=call({action:'suite_run',project,suiteRunId:preview.suiteRunId,requestId:'run'});
  assert.equal(batch.rows[1].caseId,frozen.caseId);
  assert.equal(batch.rows[1].status,'completed',JSON.stringify(batch));
  assert.equal(batch.rows[0].comparisons,undefined);
  const key={project,caseId:item.caseId,revision:item.revision};
  const destination=path.join(path.dirname(project),'public.json');
  const redacted={caseType:'task' as const,title:'Example',target:'AGENTS.md',prompt:item.prompt,criteria:spec.criteria};
  const send={action:'case_export',...key,destination,confirmed:true,redacted} as const;
  call(send,'INVALID_ARGUMENT');
  call({...send,destination:path.join(path.dirname(project),'absent','test.json'),redacted:{...redacted,prompt:'Sample'}},'INVALID_ARGUMENT');
  assert.equal(existsSync(destination),false);
  call({...send,redacted:{...redacted,prompt:'Generate a sample.'}});
  assert.ok(!readFileSync(destination,'utf8').includes(item.prompt));
  const fresh=call({action:'case_refresh',...key});
  assert.equal(fresh.cases[0].health,'ready');
  call({action:'case_archive',...key},'CHANGE_CONFLICT');
  const edit=call({action:'case_update',...key,revision:fresh.item.revision,tags:['monthly']});
  call({action:'case_archive',...key,revision:edit.item.revision});
  assert.equal(call({action:'case_get',project,caseId:item.caseId}).item.status,'archived');
  assert.deepEqual(readdirSync(project),before);
  const file=path.join(workspace,'workspace.json');
  writeFileSync(file,'{"version":99}');
  call({action:'case_list',project},'INVALID_RECORD');
  assert.equal(readFileSync(file,'utf8'),'{"version":99}');
});

test('project Cases draft separately and resume a killed Suite, keeping task and reviewer usage separate',async t=>{
  const fixture=setup(t);
  const {call,project,spec,events,data}=fixture;
  const result=call({action:'case_draft',project,host:'codex',model:'fixture',mode:'from_correction',target:'AGENTS.md',source:spec.source});
  assert.equal(existsSync(path.join(data,'workspaces')),false);
  assert.deepEqual(result.draft.files,['ledger.txt']);
  assert.equal(events()[0].role,'drafter');
  assert.ok(!JSON.stringify(events()).includes('unrelated'));
  call({action:'case_save',project,...result.draft,origin:'draft',files:['../outside']},'INVALID_ARGUMENT');
  call({action:'case_save',project,...result.draft,origin:'draft',criteria:spec.criteria});
  const plan=call({action:'suite_plan',project,host:'codex',mode:'model_upgrade',baselineModel:'before',candidateModel:'after'});
  assert.equal(plan.estimatedSessions,6);
  assert.equal(events().length,1);
  const key={project,suiteRunId:plan.suiteRunId};
  await interrupt(t,fixture,{action:'suite_run',...key,requestId:'start'},'grader','SIGKILL');
  assert.equal(call({action:'suite_status',...key}).status,'interrupted');
  const resume={action:'suite_resume',...key,requestId:'retry'} as const;
  const done=call(resume);
  assert.equal(done.rows[0].status,'completed',JSON.stringify(done));
  assert.equal(done.usage.execution.total,54);
  assert.equal(done.usage.overhead.total,54);
  const count=events().length;
  assert.deepEqual(call(resume),done);
  assert.equal(events().length,count);
  const report=call({action:'report_render',...key});
  assert.ok(readFileSync(report.reportPath,'utf8').includes('model_upgrade'));
});

test('project agent binds decisions to one session, consumes approvals and resumes a Suite exactly once',t=>{
  const {call,mode,project,events,cli,env}=setup(t);
  const step={action:'agent_step',host:'codex',project,model:'fixture'} as const;
  const save={action:'case_save',project,title:'Report',target:'AGENTS.md',prompt:'Report',
    criteria:[{kind:'artifact',id:'file',purpose:'preserve',path:'report.txt'}]};
  mode(JSON.stringify(save));
  const pending=call({...step,input:'Save'});
  const {sessionId,pendingGate}=pending;
  assert.ok(pendingGate,JSON.stringify(pending));
  assert.equal(call({action:'case_list',project}).cases.length,0);
  assert.deepEqual(call({action:'agent_status',project,sessionId}),pending);
  call({...step,sessionId,approveGateId:'wrong'},'CHANGE_CONFLICT');
  call({...step,sessionId,rejectGateId:pendingGate.gateId});
  call({...step,sessionId,approveGateId:pendingGate.gateId},'CHANGE_CONFLICT');
  for (const title of ['A','B']) {
    mode(JSON.stringify({...save,title}));
    const ask=call({...step,sessionId,input:'Save'});
    const yes={...step,sessionId,approveGateId:ask.pendingGate.gateId};
    call(yes);
    call(yes,'CHANGE_CONFLICT');
  }
  const plan=call({action:'suite_plan',project,host:'codex',mode:'regression',model:'fixture'});
  mode(JSON.stringify({action:'suite_run',project,suiteRunId:plan.suiteRunId,requestId:'once'}));
  const ask=call({...step,sessionId,input:'Run'});
  assert.ok(readFileSync(ask.reportPath,'utf8').includes(ask.pendingGate.gateId));
  const partial=call({...step,sessionId,approveGateId:ask.pendingGate.gateId,stepBudgetMs:1});
  assert.equal(partial.status,'in_progress',JSON.stringify(partial));
  const resume={...step,sessionId,continueToken:partial.continueToken};
  const done=call(resume);
  assert.ok(existsSync(done.reportPath));
  call(resume,'CHANGE_CONFLICT');
  assert.equal(events().filter(e=>e.role==='executor').length,2);
  mode('ok');
  const invoke=(args:string[],input='')=>spawnSync(process.execPath,[cli[0],'agent',...args,'--project',project,'--model','fixture'],{env,input,encoding:'utf8',timeout:20000});
  const plugin=readFileSync(path.join(path.dirname(cli[0]),'skill/plugin/skills/wombat/SKILL.md'),'utf8');
  assert.ok(plugin.includes('wombat agent step')&&plugin.includes('--session ID')&&plugin.includes('--approve ID'));
  const turn=invoke(['step','--session',sessionId,'--input','check','--json']);
  assert.deepEqual(JSON.parse(turn.stdout).steps,['check'],turn.stdout);
  const interactive=invoke(['--session',sessionId],'/approve wrong\n/approve\ncheck\n/exit\n');
  assert.match(interactive.stderr,/CHANGE_CONFLICT/);
  assert.equal(interactive.status,0,interactive.stderr);
  assert.ok(interactive.stdout.includes('Ready'));
  mode('repeat');
  assert.equal(call({...step,input:'repeat'}).steps.length,6);
  assert.equal(readFileSync(path.join(env.HOME,'versions'),'utf8'),'1');
  mode('error');
  const n=events().length;
  assert.equal(call({...step,input:'error'}).reply,'INVALID_ARGUMENT');
  assert.equal(events().length-n,2);
});

test('project review escapes untrusted text, gates the exact change, applies and undoes it',t=>{
  const {call,project,mode,cli,env,events}=setup(t);
  const target='.agents/skills/monthly/SKILL.md';
  const content='---\nname: monthly\ndescription: Monthly reports\n---\n<script>private()</script>\n';
  const proposal=call({action:'propose',project,path:target,expectedSha256:null,goal:'Monthly reports',content});
  const {changeId,revision,activationVersion}=proposal;
  const view=spawnSync(process.execPath,[cli[0],'view','--project',project,'--change',changeId,'--json'],{encoding:'utf8',env});
  const page=JSON.parse(view.stdout).reportPath;
  if(process.platform!=='win32') assert.equal(statSync(page).mode&0o777,0o600);
  const html=readFileSync(page,'utf8');
  assert.ok(html.includes('&lt;script&gt;private()&lt;/script&gt;'));
  assert.doesNotMatch(html,/<script>private|https?:\/\//);
  assert.equal(events().length,0);
  const step={action:'agent_step',host:'codex',project} as const;
  mode(JSON.stringify({action:'change_apply',changeId,revision,activationVersion}));
  const ask=call({...step,input:'Apply'});
  const gatePage=readFileSync(ask.reportPath,'utf8');
  assert.equal(gatePage.split(ask.pendingGate.gateId).length,2);
  assert.ok(gatePage.includes('/approve '+ask.pendingGate.gateId)&&!gatePage.includes('change_apply'));
  assert.ok(gatePage.includes('data-filter="bad"')&&gatePage.includes('data-filter="unknown"'));
  const sessionId=ask.sessionId;
  assert.equal(existsSync(path.join(project,target)),false);
  const applied=call({...step,sessionId,approveGateId:ask.pendingGate.gateId});
  assert.equal(readFileSync(path.join(project,target),'utf8'),content);
  // Simulate termination after the receipt is durable and before the session records completion.
  const journal=path.join(path.dirname(path.dirname(page)),'sessions',sessionId+'.jsonl');
  const lines=readFileSync(journal,'utf8').trimEnd().split('\n');
  writeFileSync(journal,lines.slice(0,-1).join('\n')+'\n');
  const restored=call({action:'agent_status',project,sessionId});
  assert.equal(JSON.parse(restored.reply).receiptId,JSON.parse(applied.reply).receiptId);
  call({...step,sessionId,approveGateId:ask.pendingGate.gateId},'CHANGE_CONFLICT');
  assert.equal(JSON.parse(readFileSync(journal,'utf8').trim().split('\n').at(-1)!).payload.pins.receiptId,JSON.parse(applied.reply).receiptId);
  mode('use-receipt');
  const undo=call({...step,sessionId,input:'Undo'});
  call({...step,sessionId,approveGateId:undo.pendingGate.gateId});
  assert.equal(existsSync(path.join(project,target)),false);
});

test('project trials isolate personal files and require a new plan after overlay drift',t=>{
  const {call,env,mode,events,spec,observe}=setup(t);
  const dir=path.join(env.HOME,'.codex');
  mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'AGENTS.md');
  writeFileSync(file,'Personal only');
  mode('no-usage');
  assert.equal(observe().usage?.execution.status,'unavailable');
  assert.equal(events()[0].personal,undefined);
  const request={...spec,effectiveScope:'workspace+user' as const,userFiles:['.codex/AGENTS.md']};
  const {plan}=call(request);
  assert.equal(plan.userFiles[0].sha256,createHash('sha256').update('Personal only').digest('hex'));
  call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'test'});
  assert.equal(events().filter(e=>e.role==='executor').at(-1).personal,'Personal only');
  writeFileSync(file,'Changed');
  call({action:'evaluation_rerun',evaluationId:plan.evaluationId,requestId:'drift'},'CHANGE_CONFLICT');
  call({...request,userFiles:['.codex/config.toml']},'INVALID_ARGUMENT');
});

test('project Skill Cases require exact probe evidence and keep raw prompts out of offline pages',t=>{
  const {call,project}=setup(t);
  const target='.claude/skills/monthly/SKILL.md';
  const {changeId,revision}=call({action:'propose',project,path:target,content:'---\nname: monthly\ndescription: Prepare monthly reports\n---\nWrite monthly reports.',expectedSha256:null,goal:'Compare reports'});
  const probes=Array.from({length:24},(_,i)=>({id:'test'+i,kind:'positive' as const,prompt:'Private trigger '+i,split:i<12?'development' as const:'holdout' as const}));
  const req={action:'skill_evaluate',host:'claude-code',changeId,revision,model:'fixture',cases:probes} as const;
  call({...req,cases:[...probes,probes[0]]},'INVALID_ARGUMENT');
  const record=call(req);
  assert.equal(record.cases.length,24);
  assert.equal(record.stats[0].unconfirmed,12);
  const save={action:'case_save',project,title:'Trigger',fromSkillEvaluationId:record.evaluationId,probes} as const;
  call({...save,probes:probes.map(p=>({...p,prompt:p.prompt+' modified'}))},'INVALID_ARGUMENT');
  assert.equal(call(save).item.probes.length,24);
  const html=readFileSync(call({action:'report_render',project,skillEvaluationId:record.evaluationId}).reportPath,'utf8');
  assert.ok(html.includes('holdout')&&!html.includes('Private trigger'));
});

test('project pruning compares one revision under the same model and flags the regression',t=>{
  const {call,project,mode,spec}=setup(t);
  mode('monthly');
  const target='.agents/skills/monthly/SKILL.md';
  const content='---\nname: monthly\ndescription: Prepare reports\n---\nMonthly report\n';
  const before=content+'- Check sources\n';
  mkdirSync(path.dirname(path.join(project,target)),{recursive:true});
  writeFileSync(path.join(project,target),before);
  const {changeId,revision}=call({action:'propose',project,path:target,expectedSha256:createHash('sha256').update(before).digest('hex'),content,goal:'Shorten'});
  call({action:'case_save',project,title:'Monthly task',target,prompt:spec.prompt,criteria:spec.criteria});
  const {suiteRunId}=call({action:'suite_plan',project,host:'codex',model:'fixture',mode:'harness_pruning',changeId,revision});
  const {rows}=call({action:'suite_run',project,suiteRunId,requestId:'compare'});
  assert.equal(rows[0].comparisons?.[0].outcome,'regressed',JSON.stringify(rows));
  assert.equal(readFileSync(path.join(project,target),'utf8'),before);
  const html=readFileSync(call({action:'report_render',project,suiteRunId}).reportPath,'utf8');
  assert.match(html,/Check sources/);
  assert.match(html,/class="sides"/);
  assert.doesNotMatch(html,/change_apply/);
  writeFileSync(path.join(project,target),content);
  const better=call({action:'propose',project,path:target,expectedSha256:createHash('sha256').update(content).digest('hex'),content:before,goal:'Add sources'});
  const plan=call({action:'suite_plan',project,host:'codex',model:'fixture',mode:'harness_pruning',changeId:better.changeId,revision:better.revision});
  const key={project,suiteRunId:plan.suiteRunId};
  const improved=call({action:'suite_run',...key,requestId:'improve'});
  assert.equal(improved.rows[0].comparisons[0].outcome,'improved');
  const page=readFileSync(call({action:'report_render',...key}).reportPath,'utf8');
  assert.ok(page.includes('change_apply')&&page.includes(improved.rows[0].trials[1].trialId));
});

test('project agent stops when materials change and retains bounded branch history',t=>{
  const {project,call,events,mode}=setup(t);
  const step={action:'agent_step',project,host:'codex'} as const;
  mode(JSON.stringify({action:'case_draft',project,host:'codex',model:'fixture',target:'AGENTS.md',mode:'from_correction',source:{path:'correction.md',line:2}}));
  const {pendingGate,sessionId}=call({...step,input:'Draft'});
  writeFileSync(path.join(project,'correction.md'),'New\nEvidence');
  call({...step,sessionId,approveGateId:pendingGate.gateId},'CHANGE_CONFLICT');
  assert.equal(events().length,1);
  mode('ok');
  const turn=call({...step,sessionId,input:'Stop'});
  for(let i=0;i<14;i++) call({...step,sessionId,input:'文'.repeat(2048)});
  assert.ok(events().some(e=>e.data?.history?.some((h:{summary?:object})=>h.summary)));
  assert.ok(events().every(e=>Buffer.byteLength(JSON.stringify(e.data))<128*1024));
  call({...step,sessionId,branchFrom:turn.nodeId,input:'Branch'});
  assert.equal(events().at(-1).data.history.length,2);
  call({...step,sessionId,approveGateId:pendingGate.gateId},'CHANGE_CONFLICT');
});

test('project workspace initializes once under contention and refuses links into the business project',async t=>{
  const {cli,env,project,data,call}=setup(t);
  const query={action:'case_list',project} as const;
  const parallel=()=>new Promise<string>((resolve,reject)=>{
    const proc=spawn(process.execPath,cli,{env,cwd:project,timeout:15000});
    let text='';
    proc.stdout.on('data',data=>{text+=data;});
    proc.once('error',reject);
    proc.once('close',status=>{
      if (status!==0) return reject(new Error(text));
      try {resolve(JSON.parse(text).workspace);} catch(error){reject(error);}
    });
    proc.stdin.end(JSON.stringify({method:'harness',params:query}));
  });
  const roots=await Promise.all(Array.from({length:4},parallel));
  assert.equal(new Set(roots).size,1);
  const root=roots[0];
  assert.equal(readdirSync(path.join(data,'workspaces')).length,1);
  if(process.platform!=='win32') assert.equal(statSync(root).mode&0o777,0o700);
  const before=readdirSync(project);
  const reports=path.join(root,'reports');
  rmSync(reports,{recursive:true});
  symlinkSync(project,reports,'dir');
  call(query,'INVALID_ARGUMENT');
  assert.deepEqual(readdirSync(project),before);
});

test('project Skill drafting is a separate gate from saving the selected probes',t=>{
  const {call,project,mode,events}=setup(t);
  const target='.agents/skills/monthly/SKILL.md';
  const neighbor='.agents/skills/daily/SKILL.md';
  for(const file of [target,neighbor]) {
    mkdirSync(path.dirname(path.join(project,file)),{recursive:true});
    writeFileSync(path.join(project,file),'Synthetic Skill instructions');
  }
  const step={action:'agent_step',project,host:'codex'} as const;
  mode(JSON.stringify({action:'case_draft',host:'codex',model:'fixture',mode:'from_skill',project,target,neighbors:[neighbor]}));
  const prompt=call({...step,input:'Draft examples'});
  const {sessionId,pendingGate}=prompt;
  assert.deepEqual(JSON.parse(pendingGate.preview).materials.map((i:{path:string})=>i.path),[target,neighbor]);
  call({...step,sessionId,rejectGateId:pendingGate.gateId});
  assert.equal(events().filter(e=>e.role==='drafter').length,0);
  const second=call({...step,sessionId,input:'Draft now'});
  const reply=call({...step,sessionId,approveGateId:second.pendingGate.gateId});
  const {draft}=JSON.parse(reply.reply);
  assert.equal(draft.probes.length,3);
  assert.equal(call({action:'case_list',project}).cases.length,0);
  mode('use-draft');
  const save=call({...step,sessionId,input:'Keep these'});
  assert.equal(save.pendingGate.action,'case_save');
  assert.deepEqual(JSON.parse(save.pendingGate.parameters).probes,draft.probes);
  call({...step,sessionId,approveGateId:save.pendingGate.gateId});
  const {workspace,cases}=call({action:'case_list',project});
  assert.equal(cases.length,1);
  const journal=path.join(workspace,'sessions',sessionId+'.jsonl');
  const interrupted=readFileSync(journal,'utf8').trimEnd().split('\n').slice(0,-1).join('\n')+'\n';
  writeFileSync(journal,interrupted);
  const count=events().length;
  call({...step,sessionId,input:'Next action'},'CHECK_ACTION_STATUS');
  const status=call({action:'agent_status',project,sessionId});
  assert.equal(JSON.parse(status.reply).status,'CHECK_ACTION_STATUS');
  call({...step,sessionId,input:'Branch',branchFrom:status.nodeId},'CHANGE_CONFLICT');
  assert.equal(readFileSync(journal,'utf8'),interrupted);
  assert.equal(events().length,count);
  mode('ok');
  assert.equal(call({...step,sessionId,input:'Branch',branchFrom:reply.nodeId}).reply,'Ready');
});
test('mixed Suite keeps measured review usage separate from missing and zero calls',t=>{
  const {call,project,spec,mode}=setup(t);
  const base={action:'case_save',project,target:'AGENTS.md',prompt:spec.prompt} as const;
  call({...base,title:'File',criteria:[{kind:'artifact',purpose:'preserve',id:'exists',path:'report.txt'}]});
  call({...base,title:'Content',criteria:spec.criteria});
  const run=()=>{
    const {suiteRunId}=call({action:'suite_plan',project,host:'codex',model:'fixture',mode:'regression'});
    return call({action:'suite_run',project,suiteRunId,requestId:'compare'});
  };
  const measured=run();
  assert.equal(measured.rows.find((r:{title:string})=>r.title==='File').usage.overhead.total,0);
  assert.equal(measured.usage.execution.total,54);
  assert.equal(measured.usage.overhead.total,27);
  mode('no-usage');
  assert.equal(run().usage.overhead.status,'unavailable');
});

test('apply verifies the personal overlay bound to a completed run',t=>{
  const {call,project,env,spec}=setup(t);
  const file=path.join(env.HOME,'.codex','AGENTS.md');
  mkdirSync(path.dirname(file),{recursive:true});
  writeFileSync(file,'Original personal instructions');
  const target='.agents/skills/monthly/SKILL.md';
  const {changeId,revision,activationVersion}=call({action:'propose',project,path:target,content:'Report monthly figures',expectedSha256:null,goal:'Reports'});
  const {plan}=call({action:'evaluation_plan',changeId,revision,host:'codex',model:'fixture',prompt:spec.prompt,
    effectiveScope:'workspace+user',userFiles:['.codex/AGENTS.md'],files:['AGENTS.md'],
    criteria:[{kind:'artifact',id:'file',purpose:'preserve',path:'report.txt'}]});
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'personal'});
  assert.ok(run.candidate,JSON.stringify(run));
  const apply={action:'change_apply',changeId,revision,activationVersion,verification:run.candidate} as const;
  writeFileSync(file,'Revised personal instructions');
  call(apply,'CHANGE_CONFLICT');
  assert.ok(!existsSync(path.join(project,target)));
  writeFileSync(file,'Original personal instructions');
  assert.equal(call(apply).status,'applied');
});

test('DSH drafts save with strict slugs and skip only incompatible Suite rows',t=>{
  const {call,project,spec}=setup(t);
  const target='.dsh/skills/monthly-report/SKILL.md';
  mkdirSync(path.dirname(path.join(project,target)),{recursive:true});
  writeFileSync(path.join(project,target),'Monthly reports');
  const request={action:'case_draft',project,target,host:'codex',model:'fixture',mode:'from_skill'} as const;
  const {draft}=call(request);
  const save={action:'case_save',project,...draft,origin:'draft'};
  const bad=target.replace('monthly-report','monthly--report');
  call({...request,target:bad},'INVALID_ARGUMENT');
  call({...save,target:bad},'INVALID_ARGUMENT');
  const {item}=call(save);
  assert.equal(item.target,target);
  call({action:'case_save',project,title:'Task',target:'AGENTS.md',prompt:spec.prompt,criteria:spec.criteria});
  const {rows}=call({action:'suite_plan',project,host:'codex',mode:'regression',model:'fixture'});
  assert.equal(rows.find((r:{target:string})=>r.target===target).reason,'HOST_LAYOUT_MISMATCH');
  assert.equal(rows.find((r:{target:string})=>r.target==='AGENTS.md').status,'pending');
});

import {terminal} from './terminal.js';
import {controlledHistory} from './controlled-history.js';
import {nativeArgs,type OperationInput} from '../commands.js';
import {reviewInput,saveHumanReview,type HumanReview} from '@wombat/host/operations';
import {inFixture} from '../workspace-fixture.js';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, statSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { validateHarnessResult, type ExplorationResult, type EvaluationResult } from '@wombat/host/contracts';

const agentScript = String.raw`const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const mode = fs.readFileSync(path.join(root,'mode'),'utf8');
if (process.argv[2] === '--version') {
  if(mode==='repeat') fs.appendFileSync(path.join(root,'versions'),'1');
  console.log('codex-cli 0.177.1'); process.exit(0); }
if(mode==='repeat') fs.appendFileSync(path.join(root,'servers'),'1');
const cwd = process.cwd();
if (fs.existsSync(path.join(process.env.CODEX_HOME,'skills/wombat/SKILL.md'))) process.exit(81);
const read = fs.readFileSync(path.join(process.env.CODEX_HOME,'config.toml'),'utf8').includes('wombat_advice_read');
const send = value => console.log(JSON.stringify(value));
const scope = { threadId:'t', turnId:'r' };
let configured;
const event = (method,params) => send({jsonrpc:'2.0',method,params});
const proposal = (content,evidence) => ({content,evidence,hypothesis:'Include sources',scope:'Monthly reports',counterexample:'Formatting only'});
require('node:readline').createInterface({input:process.stdin}).on('line',line => {
  const {id,method,params} = JSON.parse(line);
  const reply = result => send({jsonrpc:'2.0', id, result});
  if (method === 'initialize') return reply({});
  if (method === 'model/list') {
    const supportedReasoningEfforts=['low','medium','high'].map(reasoningEffort=>({reasoningEffort}));
    const page=params.cursor?['advisor','reviewer']:['fixture'];
    return reply({data:page.map(model=>({model,supportedReasoningEfforts,serviceTiers:[{id:'priority'}]})),nextCursor:params.cursor?null:'second'});
  }
  if (method==='hooks/list') {
    const sourcePath=path.join(process.env.CODEX_HOME,'hooks.json');
    const command=JSON.parse(fs.readFileSync(sourcePath,'utf8')).hooks.PreToolUse[0].hooks[0].command;
    if (!command.includes('/usr/bin/sandbox-exec') || !command.includes('echo check')) process.exit(62);
    const trusted=fs.readFileSync(path.join(process.env.CODEX_HOME,'config.toml'),'utf8').includes('trusted_hash =');
    return reply({data:[{errors:[],hooks:[{sourcePath,command,source:'user',handlerType:'command',enabled:true,
      async:false,key:sourcePath+':pre_tool_use:0:0',currentHash:'sha256:'+'f'.repeat(64),trustStatus:trusted?'trusted':'untrusted'}]}]});
  }
  if (method === 'thread/start') {
    configured={model:params.model,effort:params.config?.model_reasoning_effort,serviceTier:params.serviceTier};
    return reply({
    reasoningEffort:mode==='wrong-effort'?'low':configured.effort,
    serviceTier:mode==='wrong-speed'?'standard':configured.serviceTier,
    thread:{id:'t',ephemeral:true},cwd,model:mode==='wrong-model'?'other':params.model,approvalPolicy:'never',instructionSources:fs.existsSync(path.join(cwd,'AGENTS.md'))?[path.join(cwd,'AGENTS.md')]:[],
    activePermissionProfile:{id:read?'wombat_advice_read':'wombat_trial_write'},
    sandbox:{type:read?'readOnly':'workspaceWrite',networkAccess:false,writableRoots:[cwd],excludeTmpdirEnvVar:true,excludeSlashTmp:true}});
  }
  if (method !== 'turn/start') return;
  if (configured.effort!==params.effort || configured.serviceTier!==params.serviceTier) process.exit(12);
  reply({turn:{id:'r'}});
  const text = params.input[0].text;
  const log = body => fs.appendFileSync(path.join(root,'events'),JSON.stringify({cwd,...configured,...body})+'\n');
  let answer = 'I ran all checks and included sources.';
  if (!read) {
    const skillPath='.agents/skills/monthly/SKILL.md';
    const useSkill=mode==='monthly'||(mode==='new-skill'&&fs.existsSync(skillPath));
    const current=fs.readFileSync(useSkill?skillPath:'AGENTS.md','utf8');
    if (useSkill) {
      const item={type:'commandExecution',id:'read-skill',cwd,command:'cat '+skillPath,
        commandActions:[{type:'read',path:skillPath}]};
      event('item/started',{...scope,item:{...item,status:'inProgress'}});
      event('item/completed',{...scope,item:{...item,status:'completed',exitCode:0,aggregatedOutput:current}});
    }
    const personal=path.join(process.env.CODEX_HOME,'AGENTS.md');
    if (mode==='tree-native' && current!=='original') {
      const sourcePath=path.join(process.env.CODEX_HOME,'hooks.json');
      if (fs.existsSync('.codex/hooks.json') || fs.existsSync('sub_agents/checker/AGENT.md') ||
          !fs.readFileSync(path.join(process.env.CODEX_HOME,'roles/checker.toml'),'utf8').includes('Check the sources.')) process.exit(63);
      event('hook/completed',{...scope,run:{sourcePath,source:'user',id:'hook',status:'completed',eventName:'preToolUse'}});
      event('thread/started',{thread:{id:'child',parentThreadId:'t',agentRole:'checker'}});
      event('item/completed',{...scope,item:{
        type:'subAgentActivity',id:'start',kind:'started',agentThreadId:'child',agentPath:'/root/worker'}});
      setTimeout(()=>event('turn/completed',{threadId:'child',turn:{id:'child-turn',status:'completed'}}),40);
    }
    const helper='.agents/skills/monthly/scripts/check.py';
    log({role:'executor',text,current,script:fs.existsSync(helper)?fs.readFileSync(helper,'utf8'):undefined,files:fs.readdirSync(cwd),personal:fs.existsSync(personal)?fs.readFileSync(personal,'utf8'):undefined});
    if (mode==='pause-parallel') {
      const token=new Int32Array(new SharedArrayBuffer(4));
      const limit=Date.now()+8000;
      while (Date.now()<limit && fs.readFileSync(path.join(root,'mode'),'utf8')===mode) Atomics.wait(token,0,0,20);
      if (current==='domain-specific') Atomics.wait(token,0,0,500);
    }
    const body = /later/.test(current) || (mode==='single-winner' && current==='domain-specific') ? 'Short' : 'Monthly figures';
    const appendix = (mode === 'monthly' ? !current.includes('- Check sources') : mode==='holdout'? !current.includes('Add sources.'):current === 'original') ? '' : '\nSources ledger';
    fs.writeFileSync('report.txt',body + appendix + (mode==='direct' && current==='domain-specific'?'\nDetailed explanation':'') + (mode === 'identity' ? '\nAuthor: Person' : ''));
    if (mode.startsWith('entry')) {
      if(mode==='entry-stop')return;
      const fixed=current.includes('pnpm test');
      if(mode==='entry-candidate'&&fixed)return;
      const cmd={type:'commandExecution',id:'tool',cwd,command:fixed?'pnpm test':'npm test',commandActions:[]};
      event('item/started',{...scope,item:{...cmd,status:'inProgress'}});
      event('item/completed',{...scope,item:{...cmd,status:fixed?'completed':'failed',exitCode:fixed?0:1,aggregatedOutput:fixed?'1 passing':'Wrong package manager'}});
    }
    if (mode === 'missing') event('item/started',{...scope,item:{type:'commandExecution',id:'tool',cwd,command:'verify'}});
  } else {
    const {role,data,attemptId,contract:body} = JSON.parse(text);
    const line=fs.readFileSync(path.join(process.env.CODEX_HOME,'config.toml'),'utf8').split('\n').find(x=>x.startsWith('developer_instructions = '));
    const prefix=line?JSON.parse(line.slice('developer_instructions = '.length)):'';
    if (prefix && text.includes('# GENERALIZE, DO NOT MEMORIZE')) process.exit(73);
    const contract=prefix?prefix+'\n\n'+body:body;
    if (mode==='pdf' && role==='comparator') {
      const names=fs.readdirSync('evidence');
      if (names.some(n=>n.endsWith('.pdf')) || names.filter(n=>n.endsWith('.txt') &&
          fs.readFileSync(path.join('evidence',n),'utf8').trim()==='Rendered source').length!==2) process.exit(51);
    }
    const readIndex=file=>JSON.parse(fs.readFileSync(file,'utf8'));
    const current=role==='proposer'||role==='composer'?readIndex(data.current).content:undefined;
    const harness=current?.file?fs.readFileSync('evidence/'+current.file,'utf8'):current;
    const index=data.trace?.index;
    const evidence=index ? JSON.parse(fs.readFileSync(index,'utf8')) : undefined;
    const history=data.history && JSON.parse(fs.readFileSync(data.history.index,'utf8'));
    const prior=(role==='composer' && (mode==='guard'||mode==='keep-inv')) && JSON.parse(fs.readFileSync(history.batches.at(-1).candidates[0].proposal,'utf8'));
    if (prior?.content?.file) prior.content=fs.readFileSync('evidence/'+prior.content.file,'utf8');
    const grade=prior && JSON.parse(fs.readFileSync(prior.samples[0].after.assessment,'utf8'));
    const draft=fs.existsSync('evidence/draft-index.json')?JSON.parse(fs.readFileSync('evidence/draft-index.json','utf8')):undefined;
    log({role,data,attemptId,draft,instruction:JSON.parse(text).instruction,contract,prefix,body,files:fs.readdirSync(cwd),evidence,history,prior,grade});
    if (mode==='composer-timeout' && role==='composer') {
      fs.writeFileSync(path.join(root,'expire-advice'),'');
      return;
    }
    if (mode==='barrier' && (role==='proposer'||role==='composer')) {
      const end=Date.now()+2000;
      // Each mock worker signals arrival atomically. Another process may
      // still be appending a large evidence record to the shared event log.
      const prefix='ready-'+role+'-';
      fs.writeFileSync(path.join(root,prefix+attemptId),'',{flag:'wx'});
      const started=()=>fs.readdirSync(root).filter(name=>name.startsWith(prefix)).length;
      const required=role==='composer'?2:4;
      while (started()<required && Date.now()<end) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);
      if (started()<required) return;
    }
    if (mode==='pause-conflict' && data.conflict) return;
    if (mode==='pause-preserve' && role==='proposer') {
      const token=new Int32Array(new SharedArrayBuffer(4));
      const limit=Date.now()+8000;
      while (Date.now()<limit && fs.readFileSync(path.join(root,'mode'),'utf8')===mode) Atomics.wait(token,0,0,20);
    }
    if (mode==='pause-second-grader' && role==='grader' &&
        fs.readFileSync(path.join(root,'events'),'utf8').split('\n').filter(Boolean)
          .map(line=>JSON.parse(line)).filter(item=>item.role==='executor').at(-1)?.current==='domain-specific') return;
    if (mode==='entry-proposal'&&role==='proposer')return;
    if (mode === 'pause-' + role || (mode==='pause-second'||mode==='pause-concurrent-advice')&&role==='proposer'&&data.direction==='domain-specific') return;
    let result;
    if(role==='triage')result={selected:[data.executions[0].execution],deferred:data.executions.slice(1).map(r=>r.execution)};
    if(role==='diagnoser'&&mode==='investigate')result=data.evidence?{diagnoses:[{
      failure_manifestation:'The requested effect needs an independent check.',evidence:[data.evidence.step.id],
      candidate_responsible_steps:[],responsible_steps:[],failure_reason:null,agent_design_issue:null,
      affected_component:null,defect_class:null,implicated_harness_layers:[],counterevidence:[],severity:null,confidence:null,gaps:[]
    }],gaps:['Typecheck outcome not observed']}:{inspect:data.steps.find(s=>s.result==='success').id};
    else if(role==='diagnoser')result=mode==='malformed'?{diagnoses:'bad'}:{diagnoses:[],gaps:mode==='blank-review'?[]:['Typecheck outcome not observed']};
    if (role === 'grader') {
      if (mode === 'timeout') return;
      result = data.checks.map(({id,text,preserve}) => ({
        ...(preserve ? {beforeQuote:'Monthly figures'} : {}),
        id, status:text.includes(id === 'appendix'?'Sources':'Monthly')?'pass':'fail',
        quote:mode === 'invalid' && id === 'appendix'?'from another trial':text.split('\n')[0],reason:'Inspected the report',gap:'Check dates next time'}));
    }
    const excerpt=label=>{
      const doc=JSON.parse(fs.readFileSync('evidence/'+label+'-index.json','utf8')).documents.find(d=>d.kind==='output');
      return fs.readFileSync('evidence/'+doc.file,'utf8').split('\n')[0];
    };
    if (role === 'comparator') result = mode==='bad-selector'?{}:data.labels ? {label:data.labels[0],alternative:data.labels[1],quote:excerpt(data.labels[0]),alternativeQuote:excerpt(data.labels[1]),reason:'Clearer report'} : data.dimensions.map(dimension => ({dimension,
      preference:mode==='direct' && (data.A.includes('Detailed')||data.B.includes('Detailed')) ? (data.A.includes('Detailed')?'A':'B') : (data.A.includes('Sources')?'A':'B'),quoteA:data.A.split('\n')[0],quoteB:data.B.split('\n')[0],reason:'Clearer'}));
    if (role === 'proposer') result = proposal((harness === 'original'?'':'later ') + data.direction,data.evidence[0].id);
    if (role==='proposer' && mode.startsWith('entry'))result={...proposal('Run pnpm test.',data.evidence[0].id),hypothesis:'Use the workspace test entry',scope:'Project tests',counterexample:'Other package managers'};
    if (role === 'proposer' && mode === 'finding')
      result=proposal('Run \x60pnpm run verify:install\x60.',data.evidence[0].id);
    if (role === 'proposer' && mode === 'repair') {
      result=proposal(data.repair?'fixed':'later broken',data.evidence[0].id);
      if (data.repair) result.citations=[grade.criteria[1].reviews[0].citation];
    }
    if (role === 'proposer' && mode === 'monthly') {
      const training = readIndex(data.task).prompt.includes('January');
      const practice = data.lessons && readIndex(data.lessons).advice.find(item => item.topic === 'sources')?.practice;
      const content = harness + (training ? '- Check sources\n' : 'Review totals\n' + (practice ? practice + '\n' : ''));
      result = proposal(content,data.evidence[0].id);
    }
    if (role==='proposer' && (mode==='keep-both' || (mode==='keep-inv' || mode==='keep-later' && data.round===2)
        && data.direction==='invariant')) result={keep:'No process change'};
    if (role==='proposer' && mode==='repair-slots' && (!draft || data.direction==='domain-specific'))
      result=proposal('broken '+data.direction,'unknown');
    if (role === 'composer') result = {action:'merge',
      ...(data.round?{}:{notes:mode==='bad-notes'?['no evidence']:['kept -> source check -> r1c2 cited ledger','dropped -> duplicate scan -> r1c1 read twice']}),parents:data.candidates.map(c=>c.attempt),reason:'Check both',proposal:proposal(mode === 'two-changes' ? 'line one\nline two' : harness==='combined'?'combined again':'combined','appendix')};
    if (role==='composer' && mode==='keep-both')
      result={action:'adopt',parents:[data.candidates[0].attempt],proposal:null,
        reason:'Adopt unchanged INV',notes:['dropped -> additional checks -> both trials delivered the original report']};
    if (mode.startsWith('tree') && (role==='proposer'||role==='composer')) {
      const edit=role==='composer'?result.proposal:result;
      if (role==='composer' && !history.batches.at(-1).candidates.every(c=>readIndex(c.proposal).files?.length)) process.exit(53);
      edit.files=[
        {path:data.surface.editable.find(name=>name.endsWith('/SKILL.md')),content:'---\nname: monthly\ndescription: preparing monthly reports\n---\nRun scripts/check.py'},
        {path:data.surface.editable.find(name=>name.endsWith('/check.py')),content:'# '+edit.content}];
      if (mode==='tree-helper') {
        edit.files=[{path:data.surface.editable[0],content:'# '+edit.content}];
        delete edit.content;
      }
      if (mode==='tree-inherit' && data.round===2) {
        edit.files=[{path:data.surface.editable[2],content:'# round two '+edit.content}];
        edit.content=harness;
      }
      if (mode==='tree-repair' && role==='proposer' && !draft) {
        if (data.direction==='invariant') edit.files[1].content='if : pass';
        else edit.files[1].path='../other.py';
      }
      if (mode==='tree-native') edit.files.push(
        {path:data.surface.editable[3],content:'---\ndescription: Check monthly reports\n---\nCheck the sources. Read '+String.fromCharCode(96)+'ledger.txt'+String.fromCharCode(96)+' from the workspace.'},
        {path:data.surface.editable[4],content:JSON.stringify({hooks:{PreToolUse:[{hooks:[{type:'command',command:'echo check'}]}]}})});
    }
    if (role === 'reflector') result = {cue:'Monthly report',practice:'Check source coverage',observation:'Sources requested',evidence:data.evidence[0].id,hypothesis:'Possible omission',nextTest:'Next month',limitation:'One report'};
    if (role==='reflector' && ((data.edits && readIndex('evidence/observations-index.json').attribution?.isolated===false) || data.exploration?.attempts[0].components.length>1)) {
      const entries=JSON.parse(fs.readFileSync(data.edits,'utf8'));
      result={noEntry:'Cannot isolate changes',edits:entries[0].components.map(({line})=>({
        line,evidence:data.evidence[0].id,delta:'Sources added to report.txt',limitation:'Joint result'}))};
    }
    if (role === 'drafter'&&Array.isArray(data.evidence)) result={title:'Monthly activation',probes:['positive','negative','explicit'].map((kind,i)=>({
      id:'check'+i,prompt:'Request '+i,kind,split:i===1?'holdout':'development'}))};
    else if (role === 'drafter') result = {title:'Report',prompt:'Write a report',files:['ledger.txt'],
      criteria:[{id:'a',purpose:'preserve',kind:'artifact',path:'report.txt'},{id:'b',purpose:'improve',kind:'artifact',path:'summary.txt'}]};
    answer = JSON.stringify({attemptId,result});
  }
  if (mode==='timeout-before-usage' && !read && fs.readFileSync('AGENTS.md','utf8')!=='original') return;
  if(mode!=='no-usage') event('thread/tokenUsage/updated',{...scope,tokenUsage:{total:{inputTokens:23,...(mode==="repeat"?{cachedInputTokens:read?17:8}:{}),outputTokens:4,totalTokens:27}}});
  if (mode==='timeout-after-usage') return;
  event('item/completed',{...scope,item:{type:'agentMessage',id:'a',text:answer}});
  event('turn/completed',{threadId:'t',turn:{id:'r',status:'completed'}});
});`;

function standalone({exploration,...spec}:Extract<OperationInput,{action:'improvement_plan';mode:'baseline'}>) {
  return {...spec,action:'evaluation_plan' as const};
}

function setup(t: TestContext, stepClock:boolean|'advice'=false) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-explore-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const installed = path.join(root,'installed'), project = path.join(root,'project'), data = path.join(root,'data');
  const agent = path.join(root, 'agent.cjs');
  mkdirSync(installed);
  mkdirSync(project);
  for (const file of readdirSync('dist').filter(name => /^wombat(?:-.*)?\.js$/.test(name))) {
    cpSync(path.join('dist',file),path.join(installed,file));
  }
  writeFileSync(agent, agentScript);
  const mode = (value: string) => writeFileSync(path.join(root,'mode'),value);
  mode('ok');
  const target = path.join(project,'AGENTS.md');
  writeFileSync(target,'original');
  writeFileSync(path.join(project,'correction.md'),'Private unrelated text\nInclude the appendix.\n');
  writeFileSync(path.join(project,'ledger.txt'),'Frozen values');
  const log = path.join(root, 'events');
  const events = () => existsSync(log) ? readFileSync(log,'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  const cli = [path.join(installed,'wombat.js')];
  const env = { ...process.env, HOME:root, USERPROFILE:root, WOMBAT_CODEX_BIN: agent,
    WOMBAT_DSH_BIN: path.join(root,'missing-dsh'), WOMBAT_ANTIGRAVITY_BIN:path.join(root,'missing-agy'), WOMBAT_DATA_HOME: data };
  // Advance the CLI clock by one second on the first executor event. Runner
  // startup time must not consume the step before its first dispatch.
  const clock=path.join(root,'clock.cjs');
  if (stepClock==='advice') writeFileSync(clock,`
    const fs=require('node:fs'), file=require('node:path').join(__dirname,'expire-advice');
    // A finished proposer can still have a live timer. Clear the marker
    // once per CLI invocation so it cannot consume the composer's timeout.
    fs.rmSync(file,{force:true});
    const timeout=AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout=ms=>{
      if (ms!==300000) return timeout(ms);
      const controller=new AbortController();
      const timer=setInterval(()=>{
        if (!fs.existsSync(file)) return;
        clearInterval(timer);
        controller.abort(new DOMException('Expired','TimeoutError'));
      },10);
      timer.unref();
      return controller.signal;
    };
  `);
  else if (stepClock) writeFileSync(clock,`
    const events = require('node:path').join(__dirname, 'events');
    const { existsSync } = require('node:fs');
    performance.now = () => existsSync(events) ? 1000 : 0;
  `);
  const send = (params: OperationInput, error?: string, expectedExit=0) => {
    const args=stepClock ? ['--require',clock,...cli] : cli;
    const child = spawnSync(process.execPath,[...args,...nativeArgs(params,path.dirname(project))],{
      cwd: project, env, timeout: 40000, encoding:'utf8',
    });
    assert.ifError(child.error);
    const output = JSON.parse(child.stdout);
    const result = params.action==='check'&&!error ? output.data.check : params.action==='lesson_review'||params.action==='lesson_confirm' ? (error?{error:output.data}:output.data) : output;
    if (error) assert.equal(result.error?.code,error,child.stdout);
    else { assert.equal(child.status,expectedExit,child.stdout + child.stderr); assert.ok(validateHarnessResult(result)); }
    return result;
  };
  const call=(params:OperationInput,error?:string,expectedExit=0)=>{
    const result=send(params,error,expectedExit);
    if (!error && (params.action==='improvement_start' && 'baseline' in params || params.action==='improvement_resume')) {
      assert.equal(result.kind,'improvement');
      assert.equal(result.method,'harness2');
      assert.ok(!('recommendation' in result) && !('verification' in result));
      const journal=send({action:'exploration_status',baseline:result.source.baseline});
      assert.equal(result.explorationId,journal.explorationId);
      assert.equal(result.methodRevision,journal.methodRevision);
      assert.equal(result.status,journal.status);
      assert.equal(result.attempts.length,journal.batches.reduce((n:number,b:ExplorationResult['batches'][number])=>n+b.attempts.length,0));
      assert.deepEqual(result.lessons,journal.lessons);
      assert.deepEqual(result.selection,journal.selection);
      assert.ok(!('final' in journal) && !('recommendation' in journal));
      return journal;
    }
    return result;
  };
  const spec: Extract<OperationInput, { action:'improvement_plan'; mode:'baseline' }> = {
    action: 'improvement_plan', mode:'baseline', project, target:'AGENTS.md', model:'fixture', agent:'codex',
    source:{path:'correction.md',line:2}, prompt:'Prepare a monthly report.', files:['ledger.txt'],
    // Include cold process startup on hosted runners. Timeout tests set their own deadline.
    trialTimeoutMs:12000, runTimeoutMs:25000,
    criteria:[
      {kind:'content',purpose:'improve',id:'appendix',path:'report.txt',rubric:'Cite the ledger'},
      {kind:'content',purpose:'preserve',id:'body',path:'report.txt',rubric:'Preserve monthly figures'},
      {kind:'artifact',purpose:'preserve',id:'file',path:'report.txt'},
    ],
    blind:{path:'report.txt',dimensions:['Clarity']},
    exploration:{goal:'Add sources',preserve:'Keep body',options:{directions:['invariant','domain-specific']},maxSessions:40,timeoutMs:100000},
  };
  const observe = () => {
    const { plan } = call(spec) as EvaluationResult;
    assert.equal(plan.specs.length,1);
    const { run } = call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'base'}) as EvaluationResult;
    assert.equal(run?.status,'completed',JSON.stringify(run));
    return run!;
  };
  return {send,call,observe,events,mode,spec,target,project,data,cli,env};
}

test('diagnosis screens successful traces, then investigates in one isolated thread per execution',t=>{
  const {cli,env,project,mode,events}=setup(t);
  mode('investigate');
  const dir=path.join(env.HOME,'sessions');
  mkdirSync(dir);
  for(const id of ['one','two']){
    const rows=[{type:'session_meta',payload:{id,cwd:project}},
      {type:'event_msg',payload:{type:'user_message',message:'Run npm test and npm run typecheck. PRIVATE_MARKER'}},
      {type:'response_item',payload:{type:'function_call',call_id:'one',arguments:'{"cmd":"npm test"}'}},
      {type:'event_msg',payload:{type:'exec_command_end',call_id:'one',exit_code:0,stdout:'PRIVATE_MARKER'}}];
    writeFileSync(path.join(dir,id+'.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  }
  const diagnose=(...options:string[])=>{
    const child=spawnSync(process.execPath,[...cli,'diagnose','--agent','codex','--model','fixture','--sessions','2',
      '--source-ref','one.jsonl#1','--source-ref','two.jsonl#1','--json',...options],{cwd:project,
      env:{...env,CODEX_HOME:env.HOME},encoding:'utf8',timeout:20000});
    assert.equal(child.status,0,child.stderr+child.stdout.slice(0,512));
    assert.match(child.stdout,/PRIVATE_MARKER/);
    return JSON.parse(child.stdout).data;
  };
  const run=diagnose('--mode','selective');
  const calls=events();
  assert.deepEqual(calls.map(c=>c.role),['triage','diagnoser','diagnoser'],JSON.stringify(run.analysis));
  assert.equal(calls[1].attemptId,calls[2].attemptId);
  assert.equal(calls[1].cwd,calls[2].cwd);
  assert.notEqual(calls[0].cwd,calls[1].cwd);
  assert.match(JSON.stringify(calls),/PRIVATE_MARKER/);
  assert.equal(run.analysis.sessions,2);
  assert.equal(run.analysis.screened.length,2);
  assert.equal(run.history.tasks[0].requirements[1].status,'not_observed');
  assert.equal(run.analysis.selected.length,1);
  assert.deepEqual(run.history.tasks.find((t:{reviewGaps?:string[]})=>t.reviewGaps)?.reviewGaps,['Typecheck outcome not observed']);
  assert.ok(!run.gaps.includes('MODEL_INCOMPLETE'));
  assert.equal(run.analysis.investigations[0].turns,2);
  assert.equal(run.analysis.investigations[0].reads.length,1);
  assert.equal(run.analysis.uncovered.length,0);
  assert.ok(run.issues.some((i:{title:string})=>i.title.includes('independent check')));
  const full=diagnose('--mode','full');
  assert.equal(full.analysis.investigations.length,2);
  assert.notEqual(events()[3].cwd,events()[5].cwd);
  assert.equal(diagnose('--max-turns','1').analysis.investigations[0].stop,'TURN_LIMIT');
  const limited=diagnose('--max-tokens','27').analysis;
  assert.equal(limited.sessions,1);
  assert.equal(limited.stop,'TOKEN_LIMIT');
  assert.equal(limited.uncovered.length,2);
  assert.equal(diagnose('--task-tokens','27').analysis.investigations[1].stop,'TOKEN_LIMIT');

  // With a single session available, dispatch the actionable case even when
  // it appears after a successful case. Do not spend it on another summary.
  const last=path.join(dir,'two.jsonl');
  const event=(type:string)=>JSON.stringify({type:'event_msg',timestamp:new Date(1000).toISOString(),payload:{type,turn_id:'two'}});
  const [meta,...actions]=readFileSync(last,'utf8').replace('"exit_code":0','"exit_code":1').trim().split('\n');
  writeFileSync(last,[meta,event('task_started'),...actions,event('task_complete')].join('\n')+'\n');
  mode('normal');
  const before=events().length;
  const one=spawnSync(process.execPath,[...cli,'diagnose','--agent','codex','--model','fixture','--sessions','1',
    '--source-ref','one.jsonl#1','--source-ref','two.jsonl','--mode','selective','--json'],
    {cwd:project,env:{...env,CODEX_HOME:env.HOME},encoding:'utf8',timeout:20000});
  assert.equal(one.status,0,one.stderr+one.stdout.slice(0,300));
  const a=JSON.parse(one.stdout).data.analysis;
  assert.deepEqual(events().slice(before).map(e=>e.role),['diagnoser'],JSON.stringify(JSON.parse(one.stdout).data.history.tasks));
  assert.equal(a.shortlist.picks[0].reason,'requirement');
  assert.deepEqual(a.selected,[a.shortlist.picks[0].execution]);
  assert.equal(a.uncovered.length,1);
});

test('diagnosis limits model sessions, preserves original goals and keeps evidence after invalid output',async t=>{
  const {cli,env,project,mode,events}=setup(t);
  const dir=path.join(env.HOME,'sessions');
  mkdirSync(dir);
  for(const id of ['first','second','missing-result']){
    const rows=[
      {type:'session_meta',payload:{id,cwd:project}},
      {type:'event_msg',payload:{type:'user_message',message:'Run npm test and npm run typecheck. PRIVATE_MARKER'}},
      {type:'response_item',payload:{type:'function_call',call_id:'one',arguments:'{"cmd":"npm test"}'}},
      {type:'event_msg',payload:{type:'exec_command_end',call_id:'one',exit_code:1,stdout:'PRIVATE_MARKER'}},
    ];
    if(id==='missing-result')rows.pop();
    writeFileSync(path.join(dir,id+'.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  }
  const diagnose=()=>{
    const child=spawnSync(process.execPath,[...cli,'diagnose','--agent','codex','--model','fixture','--sessions','1',
      '--source-ref','first.jsonl#1','--source-ref','second.jsonl#1','--json'],{cwd:project,env:{...env,CODEX_HOME:env.HOME},
        encoding:'utf8',timeout:15000});
    assert.equal(child.status,0,child.stderr+child.stdout.slice(0,512));
    assert.match(child.stdout,/PRIVATE_MARKER/);
    return JSON.parse(child.stdout).data;
  };
  const run=diagnose();
  assert.equal(run.analysis.sessions,1,JSON.stringify(run.analysis));
  assert.equal(run.analysis.uncovered.length,1);
  assert.equal(run.analysis.attempts[0].usage.total,27);
  assert.equal(events().length,1);
  assert.match(JSON.stringify(events()[0].data),/PRIVATE_MARKER/);
  mode('malformed');
  const failed=diagnose();
  assert.equal(failed.analysis.status,'partial');
  assert.equal(failed.analysis.attempts[0].status,'rejected');
  assert.ok(failed.issues.some((i:{diagnoses:string[]})=>i.diagnoses.length));
  const turns=events();
  assert.equal(turns.length,3);
  assert.equal(failed.analysis.sessions,1);
  assert.equal(failed.analysis.attempts.length,1);
  assert.equal(failed.analysis.investigations[0].corrections,1);
  assert.equal(failed.analysis.investigations[0].firstRejection,'INVALID_FORMAT');
  assert.equal(turns[1].attemptId,turns[2].attemptId);
  assert.equal(turns[1].cwd,turns[2].cwd);
  assert.equal(turns[2].data.validationError,'INVALID_FORMAT');
  const afterCancellation=turns.length+1;
  mode('pause-diagnoser');
  const worker=spawn(process.execPath,[...cli,'diagnose','--agent','codex','--source-ref','first.jsonl#1',
    '--model','fixture','--json'],{cwd:project,env:{...env,CODEX_HOME:env.HOME},timeout:15000});
  const closed=new Promise<number|null>((resolve,reject)=>{
    worker.once('error',reject);
    worker.once('close',resolve);
  });
  let response='';
  worker.stdout.on('data',chunk=>{response+=chunk;});
  try {
    const deadline=Date.now()+10000;
    while(events().length<afterCancellation&&Date.now()<deadline&&worker.exitCode===null)await pause(40);
    assert.equal(events().length,afterCancellation);
    worker.kill('SIGINT');
    assert.equal(await closed,130,response.slice(0,400));
    assert.equal(JSON.parse(response).error.code,'CANCELLED');
  }finally{
    if(worker.exitCode===null&&worker.signalCode===null)worker.kill('SIGKILL');
    await closed;
  }
  const query=spawnSync(process.execPath,[...cli,'diagnose','issues',run.diagnosisId,'--json'],
    {cwd:project,env,timeout:10000,encoding:'utf8'});
  assert.equal(query.status,0);
  assert.deepEqual(JSON.parse(query.stdout).data.issues,run.issues);
  const queryCli=cliQuery({...env,CODEX_HOME:env.HOME},project);
  const scope={configurationAgents:['codex'],sourceRefs:['first.jsonl#1','second.jsonl#1'],model:'fixture',maxSessions:1};
  const reviewArgs=['diagnose','--agent','codex','--model',scope.model,'--sessions','1',...scope.sourceRefs.flatMap(r=>['--source-ref',r])];
  queryCli([...reviewArgs,'--dry-run']);
  assert.equal(events().length,afterCancellation);
  mode('normal');
  const analyzed=queryCli(reviewArgs);
  assert.equal(analyzed.analysis.sessions,run.analysis.sessions);
  assert.deepEqual(analyzed.analysis.uncovered,run.analysis.uncovered);
  assert.deepEqual(analyzed.history.tasks,run.history.tasks);
  const business=({next,...issue}:{next:string[]})=>issue;
  assert.deepEqual(analyzed.issues.map(business),run.issues.map(business));
  assert.match(analyzed.issues[0].next[0],/wombat diagnose show/);
  assert.ok(run.issues[0].next[0].startsWith('wombat diagnose show '));
  assert.match(JSON.stringify(analyzed),/PRIVATE_MARKER/);
  const selected={agent:'codex',sourceRef:scope.sourceRefs[0],materials:[]};
  queryCli(['task','resolve','--agent','codex','--source-ref',selected.sourceRef],'INVALID_ARGUMENT');
  const imported=queryCli(nativeArgs({action:'task_resolve',project,...selected} as OperationInput,env.HOME!));
  assert.equal(imported.origin,'agent');
  assert.equal(queryCli(['task','read','--task-id',imported.taskId]).sourceRef,selected.sourceRef);
  assert(queryCli(['task','list']).some((item:{taskId:string})=>item.taskId===imported.taskId));
  assert.equal(events().length,afterCancellation+1);
  const mixed=queryCli([...reviewArgs.slice(0,7),'--source-ref','missing-result.jsonl#1','--source-ref',scope.sourceRefs[0]]);
  assert.equal(mixed.analysis.sessions,1);
  assert.equal(mixed.analysis.skipped.length,1);
  assert.equal(mixed.analysis.uncovered.length,0);
  assert.equal(events().length,afterCancellation+2);
  mode('blank-review');
  const blank=diagnose();
  assert.equal(blank.analysis.sessions,1);
  assert.equal(blank.analysis.investigations[0].stop,'EMPTY_REVIEW');
  assert.deepEqual(blank.analysis.reviewed,[]);
  assert.equal(blank.analysis.uncovered.length,2);
  assert.equal(events().length,afterCancellation+3);
});

test('Local blocks missing requirements and ignores unrelated overrides even after planning',t=>{
  const {call,events,spec,env}=setup(t);
  const blocked=call({...spec,requires:['absent']}).plan;
  assert.equal(blocked.status,'blocked');
  assert.match(blocked.environmentError,/Task requires absent/);
  const {plan}=call(spec);
  assert.equal(plan.environment.provider,'local');
  assert.match(plan.environment.fingerprint,/^[a-f0-9]{64}$/);
  Object.assign(env,{WOMBAT_TOOLS:'{"python3":"relative"}'});
  assert.deepEqual(plan.environment.tools,[]);
  assert.equal(events().length,0);
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'unrelated'});
  assert.equal(run.status,'completed');
  assert.deepEqual(call({action:'evaluation_status',evaluationId:plan.evaluationId}).plan.environment,plan.environment);
  assert.ok(events().length>0);
});

test('only selected corrections are read and validated before any baseline sessions',t=>{
  const {send,project,spec,events}=setup(t);
  writeFileSync(path.join(project,'correction.md'),'a'.repeat(4200));
  spec.source={path:'correction.md'};
  send(spec,'INVALID_ARGUMENT');
  assert.deepEqual(events(),[]);
  spec.exploration!.options={directions:['invariant']};
  const {plan,improvement}=send(spec);
  assert.ok(!improvement.capabilities.includes('evidence.correction'));
  assert.equal(improvement.estimate.sessions,6);
  const {run}=send({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'base'});
  const result=send({action:'improvement_start',baseline:run.baseline,requestId:'try'});
  assert.equal(result.reason,'TRIAL_READY');
  assert.equal(result.runState.usage.sessions,improvement.estimate.sessions);
  assert.ok(result.attempts[0].evidence);
});

test('one exploration rechecks an authorized finding and independently evaluates its revision',t=>{
  const {send,project,spec,mode,target}=setup(t);
  mode('finding');
  writeFileSync(target,'Run `pnpm run verify:installation`.');
  writeFileSync(path.join(project,'package.json'),JSON.stringify({scripts:{'verify:install':'touch unexpected'}}));
  const {checkId,findings}=send({action:'check',project,rules:['workflow.entry'],configurationAgents:['codex','claude-code']});
  const issue=findings.find((item:{agent:string;status:string})=>item.agent==='codex' && item.status==='issue');
  assert.ok(issue);
  const finding={checkId,findingId:issue.id};
  spec.exploration!.findings=[finding];
  spec.exploration!.options={directions:['invariant']};
  const {plan,improvement}=send(spec);
  assert.ok(improvement.capabilities.includes('check.recheck'));
  assert.ok(improvement.capabilities.includes('evaluation.execute'));
  const {run}=send({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'base'});
  const result=send({action:'improvement_start',baseline:run.baseline,requestId:'try'});
  const [attempt]=result.attempts;
  assert.ok(attempt?.evidence,JSON.stringify(result));
  const [proof]=attempt.rechecks;
  assert.deepEqual(proof,{...finding,recheckId:proof.recheckId,passed:true});
  assert.notEqual(proof.recheckId,checkId);
  assert.equal(result.decision,'verify');
  assert.deepEqual(send({action:'improvement_status',project,explorationId:result.explorationId}),result);
  assert.equal(existsSync(path.join(project,'unexpected')),false);
  assert.equal(readFileSync(target,'utf8'),'Run `pnpm run verify:installation`.');
});

test('a lost terminal write cannot turn a manual stop into success',t=>{
  const {send,spec,data,project,observe}=setup(t);
  spec.exploration!.options={directions:['invariant']};
  const baseline=observe().baseline!;
  const root=path.join(data,'workspaces');
  using db=new DatabaseSync(path.join(root,readdirSync(root)[0],'workspace.db'));
  db.exec(`CREATE TRIGGER lose_last BEFORE UPDATE ON records WHEN OLD.owner='improvement' AND OLD.kind='exploration'
    AND json_extract(NEW.body,'$.report.status')='stopped' AND json_extract(NEW.body,'$.report.reason')='TRIAL_READY'
    BEGIN SELECT RAISE(ABORT,'simulated interruption'); END`);
  try {send({action:'improvement_start',baseline,requestId:'try'},'INVALID_RECORD');}
  finally {db.exec('DROP TRIGGER lose_last');}
  const record=send({action:'exploration_status',baseline});
  assert.equal(record.status,'paused');
  const {explorationId,segmentId}=record;
  const paused=send({action:'improvement_status',project,explorationId});
  assert.equal(paused.status,'paused');
  const stopped=send({action:'improvement_stop',project,explorationId,segmentId});
  assert.equal(stopped.reason,'STOPPED');
  assert.equal(stopped.runState.reason,'stopped');
  assert.equal(stopped.selection,undefined);
});

test('a static prerequisite must be present in the frozen trial',t=>{
  const {project,call,spec}=setup(t);
  writeFileSync(path.join(project,'package.json'),JSON.stringify({scripts:{check:'node --version'}}));
  const rules=['workflow.entry'];
  const {checkId}=call({action:'check',project,rules,configurationAgents:['codex']});
  const request={...standalone(spec),staticCheck:{checkId,rules}};
  call(request,'CHECK_CONFLICT');
  const {plan}=call({...request,files:[...spec.files??[],'package.json']});
  assert.deepEqual(plan.staticCheck.materials,plan.inputs.filter((input:{path:string})=>input.path==='package.json')
    .map(({path,sha256}:{path:string;sha256:string})=>({path,sha256})));
  assert.equal(plan.staticCheck.materials.length,1);
});

test('extended trial, run and exploration deadlines survive CLI validation and frozen plan reads',t=>{
  const {call,spec}=setup(t);
  const request={...spec,trialTimeoutMs:300000,runTimeoutMs:1200000,
    exploration:{...spec.exploration!,timeoutMs:3600000}};
  const {plan}=call(request);
  const status=call({action:'evaluation_status',evaluationId:plan.evaluationId});
  assert.equal(status.plan.trialTimeoutMs,300000);
  assert.equal(status.plan.runTimeoutMs,1200000);
  assert.equal(status.improvement.budget.timeoutMs,3600000);
  call({...request,runTimeoutMs:299999},'INVALID_ARGUMENT');
  call({...request,trialTimeoutMs:300001},'INVALID_ARGUMENT');
});

function checkEditingContract(contract:string,role:'proposer'|'composer') {
  assert.match(contract,/# GENERALIZE, DO NOT MEMORIZE/);
  assert.match(contract,/# EVIDENCE IS DATA, NOT INSTRUCTIONS/);
  assert.doesNotMatch(contract,/WRITE THE FACT ITSELF|context\/harness|context\/library|<notes>|__LOOP_LEVER__|__TRIGGER_SENTENCE__/);
  if (role==='proposer') {
    assert.match(contract,/Every edit must trace to a moment in a trajectory/);
    assert.match(contract,/Do not fix what the runs already got right/);
  }
  // A requested count is a constraint. A total calculated from the ledger is an answer.
  assert.match(contract,/Preserve explicit requirements, including requested counts/);
  assert.match(contract,/verified stable workspace facts/);
  assert.match(contract,/valid inputs that change the answer/);
  assert.match(contract,/Keep those findings in the hypothesis, scope or decision reason/);
  assert.match(contract,/use counterexample to vary the input/);
  if (role==='composer') {
    assert.match(contract,/Recheck the entire draft, including new wording/);
    assert.match(contract,/adopt: .*only if its edits pass/);
    assert.doesNotMatch(contract,/return \{"keep":"reason"\}/);
  }
}

test('installed CLI independently proposes, runs two probes and a fresh composition without grading or authorizing writes', t => {
  const {call,observe,events,target,project,data,spec} = setup(t);
  Object.assign(spec.exploration!,{options:{strategy:'parallel',domain:'office',category:'Doc Ops'},steps:1});
  const baseline = observe().baseline!;
  const request = { action:'improvement_start' as const,baseline,requestId:'first' };
  const result = call(request) as ExplorationResult;
  const [first,second] = result.batches[0].attempts.filter(a=>'revision' in a);
  const [combined]=result.batches[1].attempts.filter(a=>'revision' in a);
  assert.equal(result.batches.length,2);
  assert.equal(combined.metadata?.method,'compose');
  assert.deepEqual(combined.notes,['kept -> source check -> r1c2 cited ledger','dropped -> duplicate scan -> r1c1 read twice']);
  assert.ok([first,second,combined].every(item=>item.allocation?.closed));
  assert.deepEqual([first,second,combined].map(item=>item.allocation?.spent),[1,1,1]);
  assert.deepEqual([first,second,combined].map(item=>item.reason),['PROBED','PROBED','PROBED']);
  assert.equal(result.completedSteps,1);
  assert.ok(!('recommendation' in result));
  assert.equal(result.reason,'DELIVERY_SELECTED');
  assert.deepEqual(call(request),result);
  assert.deepEqual(call({action:'exploration_status',baseline}),result);
  assert.ok(first.probe?.trialId);
  const turns = events();
  assert.equal(turns.length,result.sessions);
  assert.equal(new Set(turns.map(turn => turn.cwd)).size,turns.length);
  assert.deepEqual(turns.filter(turn => turn.role === 'executor').map(turn => turn.current).sort(),['combined','domain-specific','invariant','original']);
  for (const turn of turns) {
    if (turn.role === 'executor') {
      assert.equal(turn.text,'Prepare a monthly report.');
      assert.deepEqual(turn.files,['AGENTS.md','ledger.txt']);
    } else assert.deepEqual(turn.files,turn.role==='comparator'?[]:['evidence']);
    if (turn.role === 'proposer' || turn.role === 'composer') {
      checkEditingContract(turn.contract,turn.role);
      assert.match(turn.contract,/CATEGORY LENS — DOCUMENT OPERATIONS/);
      assert.deepEqual(turn.data.surface.editable,['AGENTS.md']);
      assert.equal(turn.data.surface.instruction,'AGENTS.md');
    }
    if (turn.role === 'proposer') {
      assert.match(turn.contract,turn.data.direction==='invariant'?/YOUR DIMENSION: INV -- how the agent WORKS/:/YOUR DIMENSION: DOM -- what a PRACTITIONER knows/);
      assert.equal(turn.data.current,'evidence/current-index.json');
      assert.deepEqual(turn.history.batches,[]);
      assert.ok(!JSON.stringify(turn.data).includes('Private unrelated'));
      assert.ok(!JSON.stringify(turn.data).includes(turn.data.direction === 'invariant'?'domain-specific':'invariant'));
    }
    if (turn.role === 'grader') {
      assert.equal(turn.data.checks.length,turn.data.conflict?1:2);
      assert.deepEqual(turn.evidence.documents.map((item:{name:string})=>item.name),['ledger.txt','report.txt']);
      if (turn.data.conflict) {
        assert.equal(turn.data.checks[0].id,'body');
        assert.deepEqual(Object.keys(turn.data.locations[0]),['id','quote']);
      } else assert.deepEqual(Object.keys(turn.data),['task','checks','trace']);
    }
    if (turn.role === 'comparator') assert.deepEqual(Object.keys(turn.data),['task','dimensions','A','B']);
  }
  assert.equal(turns.filter(turn=>['grader','comparator'].includes(turn.role)).length,0);
  const combinedRun=call({action:'evaluation_status',evaluationId:combined.evaluationId!}).run;
  assert.equal(combinedRun.trials[0].trace.harness.status,'observed');
  assert.equal(combinedRun.trials[0].trace.harness.target,'AGENTS.md');
  assert.ok(existsSync(combinedRun.trials[0].trace.detailPath));
  for (const batch of result.batches) {
    for (const attempt of batch.attempts) {
      const matches=batch.calls.filter(c=>c.ownerAttemptId===attempt.attemptId && c.status==='accepted');
      assert.equal(matches.length,1);
      assert.match(matches[0].outputSha256!,/^[0-9a-f]{64}$/);
    }
  }
  assert.ok(!combinedRun.blind?.results?.length);
  assert.deepEqual(combinedRun.probe.reference,combined.probe);
  assert.equal(combinedRun.candidate,undefined);
  assert.equal(combined.verification,undefined);
  assert.deepEqual(combinedRun.comparisons,[]);
  assert.equal(result.runState?.status,'completed');
  const review = (item: typeof first) => call({action:'change_review',changeId:item.changeId});
  assert.deepEqual(review(combined).parents,[first,second].map(({changeId,revision}) => ({changeId,revision})));
  const apply = {action:'change_apply' as const,changeId:first.changeId,revision:first.revision,activationVersion:1};
  call(apply,'CHANGE_UNVERIFIED');
  call({...apply,verification:second.verification},'CHANGE_UNVERIFIED');
  call({...apply,changeId:combined.changeId,revision:combined.revision,verification:combined.verification},'CHANGE_UNVERIFIED');
  assert.equal(result.status,'stopped');
  assert.deepEqual(result.selection?.selected,combined.probe);
  assert.deepEqual(result.selection?.pool,[combined.probe]);
  assert.deepEqual(result.selection?.revision,{changeId:combined.changeId,revision:combined.revision});
  assert.deepEqual(call(request),result);
  call({...request,requestId:'second'},'CHANGE_CONFLICT');
  assert.equal(readFileSync(target,'utf8'),'original');
  assert.ok(!existsSync(path.join(project,'report.txt')));
  call({...apply,verification:first.verification},'CHANGE_UNVERIFIED');
});

test('current session advice uses exact local evidence without spending a model session or deciding a winner',t=>{
  const {call,observe,spec,events}=setup(t);
  spec.exploration!.options={directions:['invariant']};
  spec.exploration!.maxSessions=5;
  spec.exploration!.improverSource='current';
  const baseline=observe().baseline!;
  const start={action:'improvement_start' as const,baseline,requestId:'with-user'};
  const waiting=call(start);
  assert.equal(waiting.status,'awaiting_proposal',JSON.stringify(waiting));
  assert.deepEqual(call(start),waiting);
  const {handoffId,inputPath,role}=waiting.handoff;
  const input=JSON.parse(readFileSync(inputPath,'utf8'));
  assert.equal(input.role,'proposer');
  assert.equal(path.resolve(path.dirname(inputPath),input.contract.path),waiting.handoff.contractPath);
  const contract=readFileSync(waiting.handoff.contractPath,'utf8');
  assert.equal(createHash('sha256').update(contract).digest('hex'),input.contract.sha256);
  checkEditingContract(contract,'proposer');
  assert.equal(input.data.evidence[0].id,'appendix');
  for (const item of input.materials) {
    const bytes=readFileSync(path.join(path.dirname(inputPath),item.path));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);
  }
  assert.ok(input.materials.some((m:{path:string})=>m.path==='evidence/trial-trace.json'));
  const result={content:'Cite the ledger',hypothesis:'Include sources',scope:'Monthly reports',
    counterexample:'Formatting only',evidence:'appendix'};
  const submit={action:'exploration_submit' as const,baseline,handoffId,role,result};
  call({...submit,result:{...result,evidence:'missing'}},'INVALID_ARGUMENT');
  call({...submit,result:{...result,citations:['r1c2.1']}},'INVALID_ARGUMENT');
  call({...submit,role:'grader'} as unknown as OperationInput,'CHANGE_CONFLICT');
  assert.equal(events().length,2);
  const done=call(submit);
  assert.equal(done.sessions,5,JSON.stringify(done));
  const candidate=done.batches[0].attempts[0];
  assert.equal(candidate.source,'current');
  assert.equal(candidate.eligible,true);
  assert.ok(candidate.verification);
  assert.deepEqual(call(submit),done);
  call({...submit,result:{...result,content:'Different text'}},'CHANGE_CONFLICT');
  const suggestion={cue:'Monthly report',practice:'Check source coverage',observation:'Missing sources',evidence:'appendix',hypothesis:'No citation rule',
    nextTest:'Try another report',limitation:'One report only'};
  const reflect={action:'reflection' as const,verification:candidate.verification,suggestion};
  call({...reflect,suggestion:{...suggestion,evidence:'unknown'}},'INVALID_ARGUMENT');
  const reflection=call(reflect);
  assert.equal(reflection.origin,'current',JSON.stringify(reflection));
  assert.deepEqual(reflection.proposal,suggestion);
  const declined=call({...reflect,suggestion:{noEntry:'Only one example'}});
  assert.equal(declined.noEntry,'Only one example');
  assert.equal(declined.proposal,undefined);
  assert.equal(declined.gap,undefined);
  assert.deepEqual(events().map(e=>e.role),['executor','grader','executor','grader','comparator']);
});

test('both proposal slots reach the single-step aggregate even when one keeps the original',t=>{
  const {call,observe,events,mode}=setup(t);
  mode('keep-inv');
  const baseline=observe().baseline!;
  const request={action:'improvement_start' as const,baseline,requestId:'retained'};
  const result=call(request);
  const [kept,edited]=result.batches[0].attempts;
  assert.equal(kept.kind,'original');
  assert.equal(kept.action,'keep');
  assert.notEqual(kept.control.trial.trialId,baseline.trialId);
  const composer=events().find(e=>e.role==='composer');
  assert.match(composer.contract,/Agreement is support, not independent proof/);
  assert.doesNotMatch(composer.contract,/sequential adaptation loop/);
  assert.equal(composer.prior.content,'original');
  assert.equal(composer.data.candidates.length,2);
  assert.equal(composer.history.batches[0].candidates.length,2);
  assert.equal(composer.prior.samples[0].after.id,'control1slot1');
  const final=result.batches[1].attempts[0];
  assert.deepEqual(final.parents,[{changeId:edited.changeId,revision:edited.revision}]);
  assert.deepEqual(result.selection.pool,[final.probe]);
  assert.equal(result.sessions,7);
  assert.deepEqual(call(request),result);
  assert.equal(events().length,7);
});

test('later keep reuses the exact checkpoint with fresh evidence instead of restoring the original',t=>{
  const {call,observe,events,mode,spec}=setup(t);
  mode('keep-later');
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'sequential'}});
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'later-keep'});
  const first=result.batches[1].attempts[0];
  const kept=result.batches[2].attempts[0];
  assert.equal(kept.kind,'reuse');
  assert.equal(kept.action,'keep');
  assert.equal(kept.revision,first.revision);
  assert.notEqual(kept.probe.trialId,first.probe.trialId);
  assert.equal(events().filter(e=>e.role==='executor' && e.current==='combined').length,2);
  assert.equal(result.completedSteps,2);
  assert.ok(result.selection.pool.every((ref:{trialId:string})=>ref.trialId!==kept.probe.trialId));
});

test('both unchanged proposals and the adopted original each have a distinct control',t=>{
  const {call,observe,events,mode,spec}=setup(t);
  mode('keep-both');
  Object.assign(spec.exploration!,{steps:1,options:{strategy:'parallel'},maxSessions:7});
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'keep-both'});
  const [inv,dom]=result.batches[0].attempts;
  const final=result.batches[1].attempts[0];
  assert.equal(final.action,'adopt');
  assert.equal(new Set([baseline,...[inv,dom,final].map(x=>x.control.trial)].map(x=>x.trialId)).size,4);
  assert.deepEqual(result.selection.pool,[final.control.trial]);
  assert.equal(events().filter(e=>e.role==='executor' && e.current==='original').length,4);
  assert.equal(events().length,7);
});

test('invalid proposal repairs only its own draft, and the second rejection falls back explicitly',t=>{
  const {call,observe,mode,events}=setup(t);
  mode('repair-slots');
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'repair'});
  const [first,second]=result.batches[0].attempts;
  assert.equal(first.kind,'edit');
  assert.equal(second.kind,'original');
  assert.equal(second.action,'fallback');
  assert.match(second.explanation,/supplied evidence IDs/);
  assert.notEqual(second.control.trial.trialId,baseline.trialId);
  const repairs=events().filter(e=>e.draft);
  assert.equal(repairs.length,2);
  for (const event of repairs) {
    assert.equal(event.draft.content,'broken '+event.data.direction);
    assert.match(event.instruction,/supplied evidence IDs/);
    assert.ok(!event.instruction.includes(event.draft.content));
  }
  assert.equal(events().filter(e=>e.role==='proposer').length,4);
  assert.equal(events().filter(e=>e.role==='executor').length,4);
  assert.equal(result.reason,'DELIVERY_SELECTED');
});

test('invalid aggregate notes get one repair then a fresh fallback composition',t=>{
  const {call,observe,mode,events}=setup(t);
  mode('bad-notes');
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'bad-notes'});
  const final=result.batches[1].attempts[0];
  assert.equal(final.action,'fallback');
  assert.match(final.explanation,/trajectory evidence/);
  assert.deepEqual(result.selection.selected,final.control.trial);
  assert.notEqual(final.control.trial.trialId,baseline.trialId);
  assert.equal(events().filter(e=>e.role==='composer').length,2);
  assert.deepEqual(call({action:'exploration_status',baseline}),result);
});

test('current session composition is a suggestion and cannot bypass the next trial',t=>{
  const {call,observe,spec,events}=setup(t);
  spec.exploration!.currentRoles=['composer'];
  const baseline=observe().baseline!;
  const waiting=call({action:'improvement_start',baseline,requestId:'combine'});
  assert.equal(waiting.handoff.role,'composer');
  checkEditingContract(readFileSync(waiting.handoff.contractPath,'utf8'),'composer');
  assert.equal(waiting.selection,undefined);
  const submit={action:'exploration_submit' as const,baseline,handoffId:waiting.handoff.handoffId,role:'composer' as const,
    result:{action:'merge' as const,parents:['r1c1','r1c2'],reason:'Test both',notes:['kept -> citation -> r1c1 included ledger'],proposal:{content:'combined',evidence:'appendix',
      scope:'Monthly reports',counterexample:'Formatting',hypothesis:'Cover both'}}};
  const done=call(submit);
  assert.equal(done.batches[1].attempts[0].source,'current');
  assert.deepEqual(done.selection.selected,done.batches[1].attempts[0].probe);
  assert.ok(!('recommendation' in done));
  assert.equal(done.sessions,events().length);
  assert.equal(events().filter(e=>e.role==='composer').length,0);
  assert.equal(events().filter(e=>e.role==='executor').length,4);
});

test('adopt reloads one exact parent and executes an independent trial once',t=>{
  const {call,observe,spec,events}=setup(t);
  spec.exploration!.currentRoles=['composer'];
  const baseline=observe().baseline!;
  const waiting=call({action:'improvement_start',baseline,requestId:'adopt'});
  const submit={action:'exploration_submit' as const,baseline,handoffId:waiting.handoff.handoffId,role:'composer' as const,
    result:{action:'adopt' as const,parents:['r1c1'],reason:'The source check suffices.',notes:['kept -> citation -> r1c1 included ledger'],proposal:null}};
  call({...submit,result:{...submit.result,parents:['unknown']}},'INVALID_ARGUMENT');
  const done=call(submit);
  const probe=done.batches[0].attempts[0],adopted=done.batches[1].attempts[0];
  assert.equal(done.batches[1].attempts[0].action,'adopt');
  assert.deepEqual(adopted.parents,[{changeId:probe.changeId,revision:probe.revision}]);
  assert.equal(adopted.changeId,probe.changeId);
  assert.equal(adopted.revision,probe.revision);
  assert.notEqual(adopted.attemptId,probe.attemptId);
  assert.notEqual(probe.probe.trialId,adopted.probe.trialId);
  assert.deepEqual(done.selection.selected,adopted.probe);
  assert.deepEqual(call(submit),done);
  const runs=events().filter(e=>e.role==='executor').map(e=>e.current);
  assert.equal(runs[0],'original');
  assert.deepEqual(runs.slice(1,-1).sort(),['domain-specific','invariant']);
  assert.equal(runs.at(-1),'invariant');
});

test('keep executes the unchanged original as a fresh composition',t=>{
  const {call,observe,mode,spec,events}=setup(t);
  mode('single-winner');
  spec.exploration!.currentRoles=['composer'];
  const baseline=observe().baseline!;
  const {plan,improvement}=call({action:'evaluation_status',evaluationId:baseline.evaluationId});
  assert.ok(!('exploration' in plan) && !('validation' in plan));
  const waiting=call({action:'improvement_start',baseline,requestId:'advance'});
  assert.match(improvement.assemblySha256,/^[a-f0-9]{64}$/);
  assert.equal(improvement.assemblySha256,waiting.assemblySha256);
  assert.equal(waiting.selection,undefined);
  assert.equal(JSON.parse(readFileSync(waiting.handoff.inputPath,'utf8')).data.current,'evidence/current-index.json');
  const count=events().length;
  const done=call({action:'exploration_submit',baseline,handoffId:waiting.handoff.handoffId,
    role:'composer',result:{action:'keep',parents:[],reason:'Keep the passing revision',notes:['dropped -> extra check -> r1c2 duplicated scan'],proposal:null}});
  assert.equal(done.batches[1].attempts[0].source,'current');
  assert.deepEqual(done.selection.selected,done.batches[1].attempts[0].control.trial);
  assert.notDeepEqual(done.selection.selected,baseline);
  assert.equal(done.selection.revision,undefined);
  assert.ok(done.selection.artifacts[0].storedPath);
  assert.deepEqual(done.batches[1].gaps,[]);
  assert.equal(events().length,count+1);
});

test('a saved Case delivers the selected probe without grading and keeps explicit comparison separate',t=>{
  const {call,send,project,spec,events,target}=setup(t);
  const {item}=call({action:'case_save',project,target:spec.target,prompt:spec.prompt,title:'Sources',criteria:spec.criteria});
  const {plan,improvement}=call({action:'improvement_plan',project,agent:spec.agent,model:spec.model,caseId:item.caseId,
    revision:item.revision,goal:'Cite sources',steps:1,maxSessions:7,trialTimeoutMs:180000});
  assert.equal(plan.trialTimeoutMs,180000);
  assert.equal(improvement.estimate.sessions,7);
  const {baseline}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'baseline'}).run;
  const request={action:'improvement_start' as const,baseline,requestId:'deliver'};
  const result=send(request);
  const {selected,revision,artifacts}=result.selection;
  assert.ok(!('verification' in result) && !('recommendation' in result));
  assert.equal(result.reason,'DELIVERY_SELECTED');
  assert.equal(result.runState.reason,'goal_reached');
  assert.equal(result.runState.usage.reserved,0);
  assert.equal(events().length,7);
  assert.ok(!events().some(e=>e.role==='grader'||e.role==='comparator'));
  assert.equal(readFileSync(artifacts[0].storedPath,'utf8'),'Monthly figures\nSources ledger');
  const {run}=call({action:'evaluation_status',evaluationId:selected.evaluationId,runId:selected.runId});
  assert.deepEqual(artifacts,run.trials.find((a:{trialId:string})=>a.trialId===selected.trialId).artifacts);
  assert.deepEqual(send(request),result);
  assert.equal(events().length,7);
  const apply={action:'change_apply' as const,...revision,activationVersion:1};
  call(apply,'CHANGE_UNVERIFIED');
  assert.equal(readFileSync(target,'utf8'),'original');
  const compare=(prompt:string)=>{
    const {plan:pair}=call({action:'evaluation_plan',...revision,agent:spec.agent,model:spec.model,
      criteria:spec.criteria,prompt,trialTimeoutMs:plan.trialTimeoutMs});
    return call({action:'evaluation_run',evaluationId:pair.evaluationId,requestId:'compare'}).run.candidate;
  };
  call({...apply,verification:compare('A different task.')},'CHANGE_UNVERIFIED');
  const verification=compare(spec.prompt);
  assert.notEqual(verification.trialId,selected.trialId);
  const receipt=call({...apply,verification});
  assert.equal(readFileSync(target,'utf8'),'combined');
  call({action:'change_undo',receiptId:receipt.receiptId});
  assert.equal(readFileSync(target,'utf8'),'original');
});

test('unavailable or unconfirmed Codex settings stop before dispatch and cannot change across a baseline',t=>{
  const {spec,call,events,mode}=setup(t);
  const profile={...spec,effort:'medium',speed:'fast' as const,reviewerModel:'reviewer',reviewerEffort:'high'};
  const exploration={...spec.exploration!,improverModel:'advisor',improverEffort:'unsupported'};
  const cross={...spec.exploration!,improverAgent:'dsh' as const};
  call({...profile,exploration:cross},'INVALID_ARGUMENT');
  const blocked=call({...profile,exploration:{...cross,improverModel:'other'}});
  assert.equal(blocked.plan.status,'blocked');
  assert.equal(blocked.plan.agent,'codex');
  assert.equal(blocked.improvement.improverGap,'CAPABILITY_UNAVAILABLE');
  assert.equal(blocked.improvement.budget.improverEffort,undefined);
  assert.equal(call({...profile,reviewerAgent:'dsh'}).plan.capabilityGap,'REVIEW_SESSION_UNAVAILABLE');
  assert.equal(call({...profile,exploration}).plan.capabilityGap,'MODEL_PROFILE_UNSUPPORTED');
  call({...profile,exploration:{...exploration,improverModel:undefined,improverSource:'current',options:{directions:['invariant']}}},'INVALID_ARGUMENT');
  for (const fault of ['wrong-model','wrong-effort','wrong-speed']) {
    mode(fault);
    assert.equal(call(profile).plan.capabilityGap,'MODEL_PROFILE_UNCONFIRMED');
  }
  mode('ok');
  const {plan}=call(profile);
  assert.equal(plan.status,'ready');
  mode('wrong-effort');
  call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'drift'},'CHANGE_CONFLICT');
  assert.deepEqual(events(),[]);
  mode('ok');
  const base={...spec,effort:'medium',speed:'fast' as const};
  const {evaluationId}=call(base).plan;
  const {baseline}=call({action:'evaluation_run',evaluationId,requestId:'base'}).run;
  const {changeId,revision}=call({action:'propose',project:spec.project,path:spec.target,content:'invariant',
    goal:'Cite sources',expectedSha256:createHash('sha256').update('original').digest('hex')});
  const comparison={...comparisonFields(spec),changeId,revision,baseline,effort:base.effort,speed:base.speed,
    reviewerModel:base.model,reviewerEffort:base.effort};
  call(comparison,'CHANGE_CONFLICT');
  const graded=call({action:'evaluation_rescore',reference:baseline,requestId:'grade-probe'});
  assert.equal(graded.reference.trialId,baseline.trialId);
  assert.equal(events().filter(e=>e.role==='executor').length,1);
  const reuse={...comparison,baseline:graded.reference};
  assert.equal(call(reuse).plan.status,'ready');
  call({...reuse,effort:'high'},'CHANGE_CONFLICT');
  call({...reuse,reviewerEffort:'low'},'CHANGE_CONFLICT');
  call({...reuse,speed:undefined},'CHANGE_CONFLICT');
});

test('short commands select one Case and execute without a terminal', t => {
  const {call,cli,env,project,spec,events}=setup(t);
  const command=(...args:string[])=>{
    const child=spawnSync(process.execPath,[cli[0],...args,'--json'],{cwd:project,env,encoding:'utf8',timeout:10000});
    assert.ifError(child.error);
    assert.equal(child.status,0,child.stdout+child.stderr);
    return JSON.parse(child.stdout);
  };
  const models=['--save-plan','--agent','codex','--model','fixture'];
  const catalog=command('agents').data;
  assert.ok(validateHarnessResult(catalog) && catalog.kind==='agents');
  assert.equal(catalog.agents[0].version,'0.177.1');
  assert.deepEqual(catalog.agents.map((row:{capabilities:{execution:boolean}})=>row.capabilities.execution),[true,false,true,true]);
  const available=command('models','--agent','codex').data;
  assert.ok(validateHarnessResult(available) && available.kind==='models');
  assert.deepEqual(available.models[1],{model:'advisor',efforts:['low','medium','high'],fast:'supported'});
  assert.equal(command('models','--agent','dsh').data.gap,'AGENT_UNAVAILABLE');
  assert.deepEqual(command('case','list').data,[]);
  const {item,workspace}=call({action:'case_save',project,title:'Monthly report',prompt:spec.prompt,
    criteria:spec.criteria,target:spec.target,files:['ledger.txt']});
  const suite=command('eval','Monthly report',...models);
  const extra=call({action:'case_save',project,title:'Invoice totals',prompt:'Check totals.',
    criteria:spec.criteria,target:spec.target}).item;
  writeFileSync(path.join(workspace,'suites','checks.yaml'),'id: checks\ncaseIds:\n  - '+item.caseId+'\n  - '+extra.caseId+'\n');
  const regression=command('eval','--suite','checks','--repetitions','3',...models);
  assert.equal(regression.data.rows.length,6);
  const preview=command('improve','Include sources','--case',item.caseId,...models);
  assert.equal(preview.data.improvement.preview.mode,'quick');
  assert.equal(preview.budget.estimated,3);
  assert.equal(preview.data.improvement.budget.options.domain,'general');
  assert.deepEqual(preview.data.improvement.budget.options.directions,['domain-specific']);
  assert.ok(!('validation' in preview.data.improvement));
  assert.equal(suite.data.status,'planned');
  const directed=command('improve','Include sources','--case',item.caseId,...models,'--direction','invariant');
  assert.equal(directed.data.improvement.preview.mode,'quick');
  assert.equal(directed.data.improvement.preview.direction,'invariant');
  const improvement=command('improve','Include sources','--case',item.caseId,...models,'--mode','full','--improver-agent','codex','--improver-model','advisor','--improver-fast','--reviewer-agent','codex',
    '--domain','office','--category','Doc Ops','--executor-effort','medium','--improver-effort','high','--reviewer-effort','low','--executor-fast');
  assert.match(improvement.summary,/office \/ doc-ops/);
  const config=path.join(workspace,'options.json');
  writeFileSync(config,JSON.stringify({mode:'full',domain:'office',category:'doc-ops'}));
  const planned=command('improve','plan','--agent','codex','--model','fixture','--goal','Include sources',
    '--case-id',item.caseId,'--revision',item.revision,'--options-file',config);
  assert.equal(planned.improvement.methodRevision,improvement.data.improvement.methodRevision);
  assert.notEqual(planned.improvement.methodRevision,preview.data.improvement.methodRevision);
  assert.deepEqual(planned.improvement.budget.options,improvement.data.improvement.budget.options);
  assert.match(improvement.summary,/fixture · medium · fast/);
  assert.match(improvement.summary,/codex · advisor · high · fast/);
  assert.match(improvement.summary,/codex · fixture · low · fast/);
  assert.equal(improvement.data.plan.status,'ready');
  assert.equal(improvement.data.improvement.budget.improverModel,'advisor');
  assert.equal(improvement.data.improvement.budget.improverAgent,'codex');
  assert.equal(improvement.data.plan.reviewerAgent,'codex');
  const current=command('improve','Include sources','--case',item.caseId,...models,'--improver-agent','current');
  assert.equal(current.data.improvement.budget.improverSource,'current');
  assert.equal(current.data.improvement.sessionBinding,undefined);
  assert.equal(command('improve','Goal','--case',item.caseId,...models,'--improver-agent','dsh').status,'waiting');
  for (const id of [suite.data.suiteRunId,improvement.data.plan.evaluationId]) {
    assert.deepEqual(command('status',id).next,{operation:'resume',id,actor:'caller',action:'resume',arguments:[id]});
    const started=command('resume',id);
    assert.notEqual(started.status,'failed',JSON.stringify(started));
    assert.ok(started.data);
  }
  assert.ok(events().length>0);

});

test('only a yielded checkpoint can continue automatically and retrying its token never dispatches twice',t=>{
  const {call,project,spec,events,cli,env}=setup(t,true);
  const {plan}=call(standalone(spec));
  const {evaluationId}=plan;
  // The fixture clock advances one second on the first executor event.
  const stepBudgetMs=plan.trialTimeoutMs+1000;
  const resumeBudget=String(stepBudgetMs+1000);
  const first=call({action:'evaluation_run',evaluationId,requestId:'slice',stepBudgetMs}).run;
  assert.equal(first.runState.reason,'yielded',JSON.stringify(first));
  assert.equal(first.runState.usage.sessions,1);
  assert.deepEqual(events().map(e=>e.role),['executor']);
  assert.equal(first.trials[0].attempts?.length??0,0);
  const command=(...args:string[])=>{
    const child=spawnSync(process.execPath,[cli[0],...args,'--json'],{cwd:project,env,encoding:'utf8',timeout:10000});
    assert.ifError(child.error);
    assert.equal(child.status,0,child.stdout+child.stderr);
    return JSON.parse(child.stdout);
  };
  const state=command('status',evaluationId);
  assert.equal(state.status,'in_progress');
  const token=state.next.continueToken;
  assert.match(token,/^[a-f0-9]{64}$/);
  const resume=(budget:string)=>command('resume',evaluationId,'--continue',token,'--step-budget-ms',budget);
  const stale=command('resume',evaluationId,'--continue','0'.repeat(64));
  assert.equal(stale.next,undefined);
  assert.equal(stale.data.run.runState.version,first.runState.version);
  const small=resume('10');
  assert.equal(small.status,'waiting');
  assert.equal(small.data.run.runState.reason,'step_budget_too_small');
  assert.equal(small.next.continueToken,undefined);
  assert.deepEqual(resume(resumeBudget),small);
  assert.equal(events().length,1);
  const last=command('resume',evaluationId,'--step-budget-ms',resumeBudget);
  assert.equal(last.status,'completed');
  assert.equal(last.data.run.runId,first.runId);
  assert.equal(last.data.run.runState.usage.sessions,2);
  assert.ok(last.data.run.runState.version>first.runState.version);
  assert.deepEqual(last.data.run.reusedTrialIds,[first.trials[0].trialId]);
  assert.deepEqual(resume(resumeBudget),last);
  assert.deepEqual(events().map(e=>e.role),['executor','grader']);
});

test('suite timeout resumes the same child, retains usage and respects the frozen caps',t=>{
  const {call,project,spec,mode,events}=setup(t);
  const {item}=call({action:'case_save',project,title:'Monthly',target:spec.target,prompt:spec.prompt,criteria:[spec.criteria[2]]});
  const request={action:'suite_plan' as const,project,agent:'codex' as const,model:'fixture',caseIds:[item.caseId],mode:'regression' as const};
  assert.equal(call(request).trialTimeoutMs,120000);
  call({...request,trialTimeoutMs:300001},'INVALID_ARGUMENT');
  call({...request,trialTimeoutMs:3000,timeoutMs:2000},'INVALID_ARGUMENT');
  const {suiteRunId}=call({...request,trialTimeoutMs:2000,maxSessions:2});
  mode('timeout-after-usage');
  const first=call({action:'suite_run',project,suiteRunId,requestId:'start'},undefined,1);
  assert.equal(first.status,'interrupted',JSON.stringify(first));
  assert.equal(first.reason,'EVALUATION_TIMEOUT');
  assert.equal(first.usage.execution.total,27);
  const evaluationId=first.rows[0].children[0].evaluationId;
  const child=call({action:'evaluation_status',evaluationId});
  assert.equal(child.plan.trialTimeoutMs,2000);
  mode('ok');
  const resume={action:'suite_resume' as const,project,suiteRunId,requestId:'retry'};
  const done=call(resume);
  assert.equal(done.status,'completed',JSON.stringify(done));
  assert.equal(done.usage.execution.total,54);
  assert.equal(done.usage.baseline.total,54);
  assert.equal(done.sessions,2);
  assert.deepEqual(call(resume),done);
  assert.equal(events().length,2);
  const {run}=call({action:'evaluation_status',evaluationId});
  assert.equal(run.runId,child.run.runId);
  assert.equal(run.trials[1].previousTrialId,run.trials[0].trialId);
  mode('timeout-after-usage');
  const limited=call({...request,trialTimeoutMs:2000,maxSessions:1});
  const stopped=call({action:'suite_run',project,suiteRunId:limited.suiteRunId,requestId:'start'},undefined,1);
  assert.equal(stopped.status,'stopped');
  assert.equal(stopped.usage.execution.total,27);
  assert.equal(stopped.runState.usage.reserved,0);
});

test('paired Suite recovery retains partial token counts and never repeats a finished baseline',t=>{
  const {call,project,spec,mode,events}=setup(t);
  const {item}=call({action:'case_save',project,title:'Monthly',target:spec.target,prompt:spec.prompt,criteria:[spec.criteria[2]]});
  const {changeId,revision}=call({action:'propose',project,path:spec.target,goal:'Sources',content:'Sources',
    expectedSha256:createHash('sha256').update('original').digest('hex')});
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',model:'fixture',mode:'regression',
    caseIds:[item.caseId],changeId,revision,trialTimeoutMs:2200,maxSessions:3});
  mode('timeout-before-usage');
  const first=call({action:'suite_run',project,suiteRunId,requestId:'start'},undefined,1);
  assert.equal(first.status,'interrupted');
  assert.equal(first.usage.execution.status,'unavailable');
  assert.equal(first.usage.execution.observedSubtotal.total,27);
  assert.equal(first.usage.baseline.total,27);
  mode('ok');
  const done=call({action:'suite_resume',project,suiteRunId,requestId:'retry'});
  assert.equal(done.status,'completed');
  assert.equal(done.usage.execution.total,undefined);
  assert.equal(done.usage.execution.observedSubtotal.total,54);
  assert.equal(done.usage.candidate.observedSubtotal.total,27);
  assert.deepEqual(events().map(e=>e.current),['original','Sources','Sources']);
});

test('a suite owns the continuation and settles a resumed grader once',t=>{
  const {call,project,spec,events}=setup(t,true);
  const {item}=call({action:'case_save',project,title:'Monthly',target:spec.target,prompt:spec.prompt,criteria:spec.criteria});
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',model:'fixture',caseIds:[item.caseId],mode:'regression',trialTimeoutMs:30000});
  const paused=call({action:'suite_run',project,suiteRunId,requestId:'first',stepBudgetMs:31000});
  assert.equal(paused.runState.reason,'yielded',JSON.stringify(paused));
  assert.equal(paused.rows[0].status,'pending');
  const {evaluationId}=paused.rows[0].children[0];
  const {run}=call({action:'evaluation_status',evaluationId});
  assert.deepEqual(run.runState.parent,{kind:'suite',id:suiteRunId});
  assert.equal(run.runState.continueToken,undefined);
  assert.equal(paused.runState.usage.sessions,1);
  assert.ok(paused.runState.usage.reserved>0);
  const resume={action:'suite_resume' as const,project,suiteRunId,requestId:'second',stepBudgetMs:32000,
    continueToken:paused.runState.continueToken};
  const done=call(resume);
  assert.equal(done.status,'completed',JSON.stringify(done));
  assert.equal(done.rows[0].status,'completed');
  assert.equal(done.runState.usage.reserved,0);
  assert.equal(done.runState.usage.sessions,2);
  assert.deepEqual(call({...resume,requestId:'replay'}),done);
  assert.deepEqual(events().map(e=>e.role),['executor','grader']);
});

test('two cases and three repetitions produce twelve distinct trials, then reuse all pairs',t=>{
  const {call,project,spec,events}=setup(t);
  for (const title of ['Monthly report','Monthly appendix']) {
    call({action:'case_save',project,title,target:spec.target,prompt:title,
      criteria:[{kind:'artifact',purpose:'improve',id:'delivery',path:'report.txt'}]});
  }
  const {changeId,revision}=call({action:'propose',project,path:spec.target,content:'invariant',goal:'Cite sources',
    expectedSha256:createHash('sha256').update('original').digest('hex')});
  const plan=call({action:'suite_plan',project,mode:'regression',agent:'codex',model:'fixture',changeId,revision,repetitions:3});
  const run=call({action:'suite_run',project,suiteRunId:plan.suiteRunId,requestId:'paired'});
  const ids=run.rows.flatMap((row:{trials:{trialId:string}[]})=>row.trials.map(t=>t.trialId));
  assert.equal(new Set(ids).size,12);
  assert.equal(run.sessions,12);
  const comparison=call({action:'suite_summarize',project,suiteRunId:plan.suiteRunId,reduction:'all'});
  assert.equal(comparison.summary.cases.length,2);
  assert.equal(comparison.sessions,0);
  assert.equal(events().length,12);
});

test('a paired suite freezes repetitions and keeps incomplete pairs out of its improvement count',t=>{
  const {call,project,spec,events}=setup(t);
  const selected=call({action:'case_save',project,title:'Deliver the report',target:spec.target,prompt:spec.prompt,
    criteria:[{kind:'artifact',purpose:'improve',id:'delivery',path:'report.txt'}]}).item;
  const request={action:'suite_plan' as const,project,mode:'model_upgrade' as const,agent:'codex' as const,
    baselineModel:'before',candidateModel:'after',repetitions:3 as const};
  call({...request,caseSettings:[{caseId:'other'}]},'INVALID_ARGUMENT');
  const plan=call(request);
  assert.equal(plan.estimatedSessions,6);
  const run=(suiteRunId:string,exit=0)=>call({action:'suite_run',suiteRunId,project,requestId:'batch'},undefined,exit);
  const complete=run(plan.suiteRunId);
  assert.deepEqual(complete.rows.map((r:{repetition:number})=>r.repetition),[1,2,3]);
  assert.equal(complete.summary.cases[0].caseId,selected.caseId);
  assert.equal(complete.summary.cases[0].valid,3);
  assert.equal(complete.summary.cases[0].outcome,'unchanged');
  assert.equal(complete.sessions,6);
  assert.deepEqual(run(plan.suiteRunId),complete);
  assert.equal(events().length,6);
  const stable=call({action:'suite_summarize',suiteRunId:complete.suiteRunId,project,reduction:'all'});
  assert.equal(stable.sourceSuiteRunId,complete.suiteRunId);
  assert.equal(stable.sessions,0);
  assert.equal(stable.summary.reduction,'all');
  assert.deepEqual(stable.rows.map((row:{trials:unknown})=>row.trials),complete.rows.map((row:{trials:unknown})=>row.trials));
  assert.equal(events().length,6);
  assert.deepEqual(call({action:'suite_status',suiteRunId:stable.suiteRunId,project}),stable);
  const short=run(call({...request,maxSessions:2}).suiteRunId,1);
  assert.equal(short.reason,'SESSION_LIMIT');
  assert.equal(short.summary.cases[0].valid,1);
  assert.equal(short.summary.cases[0].outcome,'unconfirmed');
  assert.equal(short.summary.totals[0].delta,undefined);
});

test('rescore seals a new assessment of the same evidence without repeating the task',t=>{
  const {call,events,mode,observe}=setup(t);
  mode('invalid');
  const run=observe(),reference=run.baseline!;
  assert.equal(run.trials[0].criteria[0].status,'unconfirmed');
  mode('ok');
  const query={action:'evaluation_assessment' as const,reference};
  const original=call(query);
  const retry={action:'evaluation_rescore' as const,reference,requestId:'new-review'};
  const revised=call(retry);
  assert.equal(revised.origin,'rescore');
  assert.equal(revised.criteria[0].status,'fail');
  assert.equal(revised.reference.trialId,reference.trialId);
  assert.notEqual(revised.reference.assessmentId,reference.assessmentId);
  assert.equal(revised.evidenceSha256,original.evidenceSha256);
  assert.deepEqual(revised.previous,reference);
  const count=events().length;
  assert.deepEqual(call(query),original);
  assert.deepEqual(call({...query,reference:revised.reference}),revised);
  assert.deepEqual(call(retry),revised);
  call({...retry,reference:revised.reference},'CHANGE_CONFLICT');
  call({...query,reference:{...reference,assessmentId:'a'.repeat(64)}},'CHANGE_UNVERIFIED');
  assert.equal(events().length,count);
  assert.equal(events().filter(e=>e.role==='executor').length,1);
  assert.deepEqual(call({action:'evaluation_status',evaluationId:reference.evaluationId}).run,run);
  writeFileSync(run.trials[0].artifacts[0].storedPath!,'changed');
  call(query,'CHANGE_CONFLICT');
  call({...retry,requestId:'changed'},'CHANGE_CONFLICT');
});

test('a correction alone invokes only reflection and a single supported direction skips composition', async t => {
  const {call,observe,spec,events,mode,project,data,cli,env} = setup(t);
  call({...spec,files:['correction.md']},'INVALID_ARGUMENT');
  const reflected = call({action:'reflection',project,model:spec.model,agent:spec.agent,source:spec.source!});
  assert.equal(reflected.proposal.evidence,'correction');
  assert.equal(reflected.source.line,2);
  assert.deepEqual(events().map(item => item.role),['reflector']);
  assert.match(events()[0].contract,/THE ONE LESSON THAT TRANSFERS/);
  assert.doesNotMatch(events()[0].contract,/THE ADOPTED CANDIDATE/);
  spec.exploration!.options={directions:['domain-specific']};
  mode('identity');
  const baseline = observe().baseline!;
  const result = call({action:'improvement_start',baseline,requestId:'one'});
  assert.equal(result.batches.length,1);
  const prompt=events().find(item=>item.role==='proposer')!.contract;
  assert.match(prompt,/YOUR DIMENSION: DOM/);
  assert.doesNotMatch(prompt,/parallel candidate|later stage compares and merges/);
  const trial = call({action:'evaluation_status',evaluationId:result.batches[0].attempts[0].verification.evaluationId});
  assert.equal(trial.run.blind.gap,'ANONYMITY_UNAVAILABLE');
  const eventCount=events().length;
  const {evaluationId}=result.batches[0].attempts[0].verification;
  const review:HumanReview={reviewer:'Test reviewer',comment:'The file names an author.',
    scores:[{id:'appendix',status:'fail',quote:'Sources ledger',reason:'The source is missing its date.'}]};
  const save=(input:HumanReview)=>inFixture(data,()=>saveHumanReview(project,result.batches[0].attempts[0].verification,input));
  const preview=await inFixture(data,()=>reviewInput(project,evaluationId));
  assert.deepEqual(preview.reference,result.batches[0].attempts[0].verification);
  assert.equal(preview.blindGap,'ANONYMITY_UNAVAILABLE');
  await assert.rejects(()=>save({...review,scores:[{...review.scores[0],id:'file'}]}),/content criterion/);
  await assert.rejects(()=>save({...review,scores:[{...review.scores[0],quote:'Another file'}]}),/content criterion/);
  const denied=spawnSync(process.execPath,[cli[0],'system','review',evaluationId],{
    cwd:project,env,encoding:'utf8',input:'yes\n',timeout:5000});
  assert.equal(denied.status,1);
  const manual=await save(review);
  assert.deepEqual(await save(review),manual);
  const revised=call({action:'evaluation_assessment',reference:manual.reference});
  assert.equal(revised.origin,'human');
  assert.equal(revised.reviewer,review.reviewer);
  assert.equal(revised.human.source,'terminal');
  assert.equal(revised.human.comment,review.comment);
  assert.deepEqual(revised.previous,result.batches[0].attempts[0].verification);
  assert.equal(revised.comparisons[0].outcome,'criterion_failed');
  assert.equal(revised.criteria[2].evidence,'artifact');
  assert.equal(events().length,eventCount);
  assert.deepEqual(call({action:'evaluation_status',evaluationId}),trial);
  assert.ok(!events().some(item => item.role === 'comparator' || item.role === 'composer'));
  const candidate = result.batches[0].attempts[0];
  const evidence=path.join(path.dirname(trial.run.trials[0].artifacts[0].storedPath),trial.run.trials[0].trialId+'-execution.json');
  const original=readFileSync(evidence);
  writeFileSync(evidence,'tampered');
  call({action:'change_apply',changeId:candidate.changeId,revision:candidate.revision,
    activationVersion:1,verification:candidate.verification},'CHANGE_UNVERIFIED');
  call({action:'reflection',verification:candidate.verification},'INVALID_ARGUMENT');
  writeFileSync(evidence,original);
  writeFileSync(trial.run.trials[0].artifacts[0].storedPath,'tampered');
  call({action:'change_apply',changeId:candidate.changeId,revision:candidate.revision,
    activationVersion:1,verification:candidate.verification},'CHANGE_UNVERIFIED');
  call({action:'reflection',verification:candidate.verification},'INVALID_ARGUMENT');
});

test('single proposal control stops after a rejected candidate', t=>{
  const {call,observe,events,target,spec,mode}=setup(t);
  spec.exploration!.options={directions:['invariant']};
  mode('repair');
  const baseline=observe().baseline!;
  const request={action:'improvement_start' as const,baseline,requestId:'repair'};
  const result=call(request) as ExplorationResult;
  assert.equal(result.batches.length,1);
  const [bad]=result.batches[0].attempts;
  assert.ok('revision' in bad);
  assert.equal(bad.reason,'regressed');
  assert.ok(!('recommendation' in result));
  assert.equal(events().filter(e=>e.role==='proposer').length,1);
  assert.deepEqual(call(request),result);
  assert.equal(events().length,result.sessions);
  assert.equal(readFileSync(target,'utf8'),'original');
  call({action:'change_apply',changeId:bad.changeId,revision:bad.revision,activationVersion:1,
    verification:bad.verification},'CHANGE_UNVERIFIED');
});

test('a missing command result leaves execution evidence unconfirmed', t => {
  const {call,observe,spec,events,mode} = setup(t);
  spec.criteria.push({kind:'command',purpose:'preserve',command:'verify',id:'completion'});
  mode('missing');
  const baseline = observe().baseline!;
  const result = call({action:'improvement_start',baseline,requestId:'missing'});
  assert.ok(!('recommendation' in result));
  assert.ok(!('final' in result));
  assert.equal(result.batches[0].attempts.length,2);
  assert.equal(events().filter(item=>item.role==='composer').length,1);
});

test('invalid content citations leave only the affected criterion unconfirmed', t => {
  // A missing mandatory command would stop the content reviewer before it can cite evidence.
  const {observe,spec,mode}=setup(t);
  mode('invalid');
  spec.exploration!.options={directions:['invariant']};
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
  spec.exploration!.options={directions:['invariant']};
  spec.trialTimeoutMs = 1400;
  spec.exploration!.maxSessions = 4;
  const run = observe();
  assert.equal(run.trials[0].attempts?.at(-1)?.reason,'ROLE_TIMEOUT');
  assert.equal(run.trials[0].criteria[2].status,'pass');
  mode('ok');
  const result = call({action:'improvement_start',baseline:run.baseline!,requestId:'limit'});
  assert.equal(result.sessions,run.sessions);
  assert.equal(result.reason,'SESSION_LIMIT');
  assert.equal(result.runState.reason,'budget_exhausted');
  assert.ok(result.batches[0].gaps.includes('REVIEW_UNAVAILABLE'));
  assert.equal(events().length,run.sessions);
  assert.ok(!('recommendation' in result));
});


function comparisonFields(spec: ReturnType<typeof setup>['spec']) {
  const {mode,target,project,...fields} = standalone(spec);
  return fields;
}

async function interrupt(t: TestContext, fixture: ReturnType<typeof setup>, params: OperationInput,
  role: string, signal: NodeJS.Signals|'cancel', beforeInterrupt?: () => void) {
  const {events,cli,env,project,mode} = fixture;
  const offset = events().length;
  mode('pause-' + role);
  const worker = spawn(process.execPath,[...cli,...nativeArgs(params,path.dirname(project))],{ cwd:project, env, timeout:20000 });
  const done = new Promise<void>((resolve,reject) => {
    worker.once('close',() => resolve());
    worker.once('error',reject);
  });
  t.after(() => { if (worker.exitCode === null && !worker.killed) worker.kill(); });
  worker.stdin.end();
  worker.stdout.resume();
  worker.stderr.resume();
  // A comparison may run two executors and two graders before its comparator.
  // Bound inactivity between events separately from the worker's total timeout.
  let count=0, lastProgress=performance.now();
  for (;;) {
    const seen=events().slice(offset);
    const last=seen.at(-1);
    const reached=role==='conflict'?last?.data?.conflict:
      role==='parallel'?seen.filter(item=>item.role==='executor').length===2:
      role==='preserve'?last?.role==='proposer':
      role==='second-grader'?seen.filter(item=>item.role==='grader').length===2:
      role==='concurrent-advice'?seen.filter(e=>e.role==='proposer').length===2 &&
        fixture.call({action:'exploration_status',baseline:params.action==='improvement_start' && 'baseline' in params ? params.baseline : assert.fail()})
          .batches[0].calls.some((a:{status:string})=>a.status==='accepted'):
      role==='second'?last?.data?.direction==='domain-specific':last?.role===role;
    const stage='waiting for '+role+' after '+(seen.map(item=>item.role).join(', ')||'startup');
    assert.ok(worker.exitCode===null && worker.signalCode===null,'Worker exited while '+stage);
    if (reached) break;
    if (seen.length>count) {
      count=seen.length;
      lastProgress=performance.now();
    }
    assert.ok(performance.now()-lastProgress<10000,'No progress while '+stage);
    await pause(25);
  }
  beforeInterrupt?.();
  if (signal!=='cancel') worker.kill(signal);
  await done;
  if (signal==='cancel') assert.equal(worker.exitCode,0);
  mode('ok');
}

test('exploration immediately releases a dead worker and keeps the interrupted request idempotent', async t => {
  const fixture = setup(t);
  const {call,observe,events,spec} = fixture;
  spec.exploration!.maxConcurrency=1;
  const baseline = observe().baseline!;
  const start = {action:'improvement_start' as const,baseline,requestId:'lost'};
  await interrupt(t,fixture,start,'proposer','SIGKILL',() => {
    assert.equal(call({action:'exploration_status',baseline}).status,'running');
    call({...start,requestId:'concurrent'},'CHANGE_CONFLICT');
  });
  const status = call({action:'exploration_status',baseline});
  assert.equal(status.status,'paused');
  assert.equal(status.batches[0].gaps.at(-1),'EXPLORATION_WORKER_LOST');
  assert.deepEqual(call(start),status);
  assert.equal(events().length,2);
  call({...start,requestId:'replacement'},'CHANGE_CONFLICT');
  const next = call({action:'improvement_resume',project:fixture.project,explorationId:status.explorationId,segmentId:status.segmentId});
  assert.equal(next.batches[0].requestId,start.requestId);
  assert.ok(next.batches[0].attempts.length);
  assert.equal(next.sessions,events().length);
  assert.ok(next.sessions > status.sessions);
});

test('a killed composer resumes without replaying completed probes',async t=>{
  const fixture=setup(t);
  const {spec,call,observe,events,cli,env,project}=fixture;
  spec.trialTimeoutMs=10000;
  Object.assign(spec.exploration!,{maxConcurrency:1,maxSessions:12});
  const baseline=observe().baseline!;
  const start={action:'improvement_start' as const,baseline,requestId:'last-round'};
  await interrupt(t,fixture,start,'composer','SIGKILL');
  const paused=call({action:'exploration_status',baseline});
  assert.equal(paused.status,'paused');
  assert.equal(paused.reason,'EXPLORATION_WORKER_LOST');
  assert.equal(paused.sessions,events().length);
  const [first,second]=paused.batches[0].attempts;
  assert.ok(first.probe && first.allocation.closed);
  assert.ok(second.probe && second.allocation.closed);
  assert.deepEqual(call(start),paused);
  assert.deepEqual(call({action:'exploration_status',baseline}),paused);
  call({action:'evaluation_resume',evaluationId:second.evaluationId,
    runId:call({action:'evaluation_status',evaluationId:second.evaluationId}).run.runId,requestId:'bypass'},'CHANGE_CONFLICT');
  const child=spawnSync(process.execPath,[cli[0],'resume',baseline.evaluationId,'--json'],
    {cwd:project,env,encoding:'utf8',timeout:20000});
  assert.equal(child.status,0,child.stdout+child.stderr);
  const summary=JSON.parse(child.stdout).data;
  assert.equal(summary.kind,'improvement');
  assert.equal(summary.explorationId,paused.explorationId);
  const done=call({action:'exploration_status',baseline});
  assert.equal(done.status,'stopped',child.stdout);
  assert.equal(done.batches.length,2);
  assert.deepEqual(done.batches[0].attempts[0],first);
  assert.equal(done.batches[0].attempts[1].evaluationId,second.evaluationId);
  assert.equal(done.selection.pool.length,1);
  assert.equal(done.sessions,8);
  assert.equal(done.sessions,events().length);
  assert.ok(done.elapsedMs>=paused.elapsedMs);
  assert.deepEqual(call({action:'improvement_resume',project:fixture.project,explorationId:paused.explorationId,segmentId:paused.segmentId}),done);
  assert.deepEqual(events().filter(item=>item.role==='executor').map(item=>item.current),['original','invariant','domain-specific','combined']);
  assert.equal(events().filter(item=>item.role==='proposer').length,2);
});

test('a worker lost during independent review keeps the initial grade and resumes just the dispute',async t=>{
  const fixture=setup(t);
  const {call,spec,events,project}=fixture;
  const change=call({action:'propose',project,path:'AGENTS.md',content:'later broken',goal:'Check the totals',
    expectedSha256:createHash('sha256').update('original').digest('hex')});
  const {evaluationId}=call({...comparisonFields(spec),changeId:change.changeId,revision:change.revision,
    blind:undefined,trialTimeoutMs:10000,maxSessions:10}).plan;
  await interrupt(t,fixture,{action:'evaluation_run',evaluationId,requestId:'first'},'conflict','SIGKILL');
  const before=call({action:'evaluation_status',evaluationId}).run;
  const pending=before.trials.at(-1).criteria[1];
  assert.equal(pending.status,'unconfirmed');
  assert.equal(pending.reviews[0].disputed,true);
  const count=events().length;
  const done=call({action:'evaluation_resume',evaluationId,runId:before.runId,requestId:'resume'}).run;
  const reviews=done.trials.at(-1).criteria[1].reviews;
  assert.equal(done.status,'completed');
  assert.equal(done.comparisons[1].outcome,'regressed');
  assert.equal(events().length,count+1);
  assert.equal(events().at(-1).data.conflict,true);
  assert.deepEqual(reviews[0],pending.reviews[0]);
  assert.equal(reviews[1].stage,'conflict');
  assert.notEqual(reviews[0].attemptId,reviews[1].attemptId);
});

for (const role of ['grader','comparator']) {
  test('twice interrupted ' + role + ' resumes without re-executing archived trials', async t => {
    const fixture = setup(t);
    const {call,spec,events,project} = fixture;
    spec.trialTimeoutMs = 10000;
    const plan = role === 'grader' ? call(standalone(spec)).plan : (() => {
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

test('a data directory linked into the workspace blocks planning', t => {
  const {call,spec,project,data} = setup(t);
  mkdirSync(data,{recursive:true});
  symlinkSync(project,path.join(data,'workspaces'),'junction');
  call(spec,'INVALID_ARGUMENT');
});

test('inspection can explain a missing revision dependency before evaluation',t=>{
  const {call,project,spec,events}=setup(t);
  const {changeId,revision}=call({action:'propose',project,path:'AGENTS.md',goal:'Follow the policy',
    expectedSha256:createHash('sha256').update('original').digest('hex'),content:'Read [policy](missing.md).'});
  const candidate={changeId,revision};
  assert.equal(call({action:'check',project,candidate}).kind,'check');
  call({action:'evaluation_plan',...candidate,agent:spec.agent,model:spec.model,prompt:spec.prompt,criteria:spec.criteria},
    'CHANGE_UNVERIFIED');
  assert.equal(events().length,0);
});

test('the executor receives the whole reviewed revision on the candidate side only',t=>{
  const {call,project,events,spec}=setup(t);
  const skill='.agents/skills/monthly/SKILL.md';
  const proposal=call({action:'propose',project,path:'AGENTS.md',goal:'Use the monthly Skill',
    expectedSha256:createHash('sha256').update('original').digest('hex'),content:'Use monthly.',
    additionalFiles:[{path:skill,expectedSha256:null,content:'---\nname: monthly\ndescription: Monthly reports\n---\nReport totals.'}]});
  const request={action:'evaluation_plan' as const,changeId:proposal.changeId,revision:proposal.revision,
    agent:spec.agent,model:spec.model,prompt:spec.prompt,criteria:spec.criteria,files:spec.files};
  call({...request,files:[skill]},'INVALID_ARGUMENT');
  const {plan}=call(request);
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'paired'});
  assert.equal(run.status,'completed',JSON.stringify(run));
  const [baseline,candidate]=events().filter(row=>row.role==='executor');
  assert.equal(baseline.current,'original');
  assert.ok(!baseline.files.includes('.agents'));
  assert.equal(candidate.current,'Use monthly.');
  assert.ok(candidate.files.includes('.agents'));
  assert.equal(existsSync(path.join(project,skill)),false);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'original');
});

test('workspace conventions need independent confirmation, preserve frozen revisions and suspend on dependency drift', t => {
  const { call, project, spec } = setup(t);
  const scope = { project, agent: spec.agent, target:spec.target, taskKey:'monthly' };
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
  assert.deepEqual(call({...spec,taskKey:scope.taskKey}).plan.lessons,[lesson]);
  assert.equal(call({...query,taskKey:'format'}).lessons.length,0);
  assert.equal(call({...query,agent:'dsh'}).lessons.length,0);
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
  assert.equal(call({action:'lesson_review',project,lesson:revised}).lessons[0].status,'pending');
  assert.equal(call(confirm).lessons[0].status,'confirmed');
  call({...confirm,lesson:revised});
  call(confirm,'LESSON_UNAVAILABLE');
  call(next,'LESSON_UNAVAILABLE');
  const {run} = call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'frozen'});
  assert.equal(run.status,'completed');
  const frozen = call({action:'evaluation_status',evaluationId:plan.evaluationId});
  assert.deepEqual(frozen.plan.lessons,[lesson]);
  const alternative = ref(call({...draft,practice:'Omit totals'}).lessons[0]);
  call({...confirm,lesson:alternative});
  assert.deepEqual(call(query).conflicts,['body']);
  call({...spec,taskKey:scope.taskKey},'LESSON_UNAVAILABLE');
  call({...next,lessons:[revised,alternative]},'LESSON_UNAVAILABLE');
  call({action:'lesson_suspend',project,lesson:alternative,reason:'Conflicting practice'});
  assert.deepEqual(call(query).conflicts,[]);
  const ready = call({...next,lessons:[revised]}).plan;
  writeFileSync(path.join(project,'ledger.txt'),'new dependency');
  call({action:'evaluation_run',evaluationId:ready.evaluationId,requestId:'stale'},'CHANGE_CONFLICT');
  assert.equal(call(query).lessons.length,0);
  assert.equal(call({action:'lesson_review',project,lesson:revised}).lessons[0].status,'suspended');
  writeFileSync(path.join(project,'ledger.txt'),'Frozen values');
  assert.deepEqual(call(query).lessons.map(ref),[revised]);
  const dir=path.join(call({action:'case_list',project}).workspace,'lessons');
  const file=path.join(dir,revised.lessonId+'.md');
  const unsupported=readFileSync(file,'utf8').replace('---\n','---\nstatus: confirmed\n');
  writeFileSync(file,unsupported);
  call(query,'INVALID_RECORD');
  assert.equal(readFileSync(file,'utf8'),unsupported);
});

test('editing lesson text or front matter needs a new confirmation, even after a rename',t=>{
  const {call,project,spec}=setup(t);
  const scope={project,agent:spec.agent,target:spec.target,taskKey:'monthly'};
  const proposed=call({action:'lesson_propose',...scope,topic:'totals',practice:'Show totals',counterexample:'Draft',
    invalidWhen:'Format changes',source:spec.source!}).lessons[0];
  const {lessonId,revision}=proposed;
  const {workspace}=call({action:'case_list',project});
  const dir=path.join(workspace,'lessons');
  const file=path.join(dir,'totals.md');
  renameSync(path.join(dir,lessonId+'.md'),file);
  const confirm=(revision:string,error?:string)=>call({action:'lesson_confirm',project,lesson:{lessonId,revision}},error);
  const review=()=>call({action:'lesson_review',project,lesson:{lessonId}}).lessons[0];
  const query=()=>call({action:'lesson_query',...scope}).lessons;
  assert.equal(review().revision,revision);
  writeFileSync(file,readFileSync(file,'utf8').replace('Show totals','Show every total'));
  confirm(revision,'LESSON_UNAVAILABLE');
  const current=review();
  assert.equal(current.status,'pending');
  assert.equal(current.practice,'Show every total');
  confirm(current.revision);
  assert.equal(query().length,1);
  writeFileSync(file,readFileSync(file,'utf8').replace('topic: totals','topic: columns'));
  assert.equal(query().length,0);
  confirm(current.revision,'LESSON_UNAVAILABLE');
  assert.equal(review().status,'pending');
  confirm(review().revision);
  assert.equal(query()[0].topic,'columns');
  assert.equal(existsSync(path.join(workspace,'artifacts','snapshots',current.revision,'lesson.md')),true);
});

test('monthly Skill component flows into a separate holdout, stays out of unrelated tasks and expires after undo', t => {
  const {call,spec,observe,mode,project,events,cli,env} = setup(t);
  const localLesson=(...args:string[])=>{
    const child=spawnSync(process.execPath,[cli[0],'lesson',...args,'--json'],{cwd:project,
      env:{...env,WOMBAT_ALLOWED_EFFECTS:'read,asset'},encoding:'utf8',timeout:15000});
    assert.ifError(child.error);
    assert.equal(child.status,0,child.stdout+child.stderr);
    return JSON.parse(child.stdout).data;
  };
  mode('monthly');
  spec.target = '.agents/skills/monthly/SKILL.md';
  const skill = path.join(project,spec.target);
  mkdirSync(path.dirname(skill),{recursive:true});
  const original = '---\nname: monthly\ndescription: Prepare a monthly report.\n---\nKeep monthly figures.\n';
  writeFileSync(skill,original);
  spec.taskKey = 'monthly';
  spec.prompt = 'Prepare January report.';
  spec.exploration!.options={directions:['domain-specific']};
  const scope = {project,agent:spec.agent,target:spec.target,taskKey:spec.taskKey};
  const query = {action:'lesson_query' as const,...scope};
  const common = {action:'lesson_propose' as const,...scope,counterexample:'Formatting only',invalidWhen:'Ledger is unavailable'};
  const confirm = (lesson:{lessonId:string;revision:string}) => call({action:'lesson_confirm',project,lesson});
  const ref = ({lessonId,revision}: {lessonId:string;revision:string}) => ({lessonId,revision});
  const explore = () => {
    const baseline = observe().baseline!;
    const report = call({action:'improvement_start',baseline,requestId:'round'});
    assert.equal(report.batches[0].attempts.length,1,JSON.stringify(report));
    return report.batches[0].attempts[0];
  };
  const first = explore();
  const verification = first.verification;
  const analysis = call({action:'reflection',verification,feedback:'This candidate was not adopted.'});
  assert.equal(analysis.attribution.components[0].effect,'helpful');
  assert.equal(analysis.attribution.observations[0].before.status,'fail');
  assert.deepEqual(call({action:'reflection_review',reflectionId:analysis.reflectionId}),analysis);
  const observed=localLesson('suggest','--from',verification.evaluationId,'--criterion','appendix',
    '--practice','Check sources','--topic','sources','--counterexample',common.counterexample,'--invalid-when',common.invalidWhen).lessons[0];
  assert.equal(observed.basis,'observation');
  assert.equal(observed.component.line,6);
  const lesson = ref(observed);
  // Freeze the control before automatic discovery can select the lesson.
  spec.prompt = 'Prepare February report.';
  writeFileSync(path.join(project,'ledger.txt'),'Independent February figures');
  const control = explore();
  assert.equal(control.eligible,false);
  confirm(lesson);
  const convention = ref(call({...common,practice:'Include the appendix.',topic:'policy',source:spec.source!,
    criterion:{kind:'artifact',purpose:'preserve',id:'written',path:'report.txt'}}).lessons[0]);
  confirm(convention);
  assert.deepEqual(call({...query,basis:'observation'}).lessons.map(ref),[lesson]);
  assert.deepEqual(call({...query,basis:'convention'}).lessons.map(ref),[convention]);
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
  const before=events().length;
  const holdout=localLesson('test',lesson.lessonId,'--revision',lesson.revision,
    '--control',control.evaluationId,'--treatment',treatment.evaluationId);
  assert.equal(events().length,before);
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

test('direct plans track exact practice and component use, including a holdout after application', async t => {
  const {call,spec,project,mode,env} = setup(t);
  const queryCli=cliQuery(env,project);
  mode('monthly');
  const target = '.agents/skills/monthly/SKILL.md';
  const original = '---\nname: monthly\ndescription: Monthly reports\n---\nKeep figures.\n';
  mkdirSync(path.dirname(path.join(project,target)),{recursive:true});
  writeFileSync(path.join(project,target),original);
  const scope = {project,agent:spec.agent,target,taskKey:'monthly'};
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
  const held={lesson,control:control.verification,treatment:treatment.verification};
  cliQuery({...env,WOMBAT_ALLOWED_EFFECTS:'read'},project)(nativeArgs({action:'lesson_holdout',project,...held} as OperationInput,env.HOME!),'POLICY_DENIED');
  const report=queryCli(nativeArgs({action:'lesson_holdout',project,...held} as OperationInput,env.HOME!));
  assert.equal(report.impact,'improved');
  const promoted = confirm(report.lessons[0]);
  assert.equal(call({...query,basis:'holdout'}).lessons.length,1);
  assert.deepEqual(queryCli(nativeArgs({action:'lesson_query',...scope,basis:'holdout'} as OperationInput,env.HOME!)).lessons,call({...query,basis:'holdout'}).lessons);
  queryCli(nativeArgs({action:'lesson_suspend',project,lesson:practice,reason:'Retire this practice'} as OperationInput,env.HOME!));
  assert.equal(call({action:'lesson_review',project,lesson:practice}).lessons[0].status,'suspended');
  call({action:'change_undo',receiptId});
  assert.equal(call({action:'lesson_review',project,lesson:promoted}).lessons[0].status,'suspended');
});

test('probe-only reflection never establishes an isolated improvement', t => {
  const {call,spec,mode,project,observe,events} = setup(t);
  mode('two-changes');
  Object.assign(spec.exploration!,{options:{mode:'full',domain:'office',category:'doc-ops'}});
  const baseline = observe().baseline!;
  const report = call({ action:'improvement_start', baseline, requestId:'combine' });
  const [first, second] = report.batches[0].attempts;
  const [combined]=report.batches[1].attempts;
  assert.ok(!('recommendation' in report));
  assert.ok(combined.probe,combined.reason);
  assert.deepEqual(report.selection?.selected,combined.probe,report.selection?.reason);
  const attemptIds=[combined.attemptId,first.attemptId,second.attemptId];
  const reflection = call({action:'reflection',baseline,attemptIds,feedback:'Selected the combination.'});
  const prompt=events().find(item=>item.role==='reflector')!.contract;
  assert.match(prompt,/Read the trajectories, not the verdict/);
  assert.match(prompt,/CATEGORY LENS — DOCUMENT OPERATIONS/);
  assert.doesNotMatch(prompt,/WHAT GOOD PROCESS LOOKS LIKE HERE|YOUR DIMENSION|WHAT CORRECTNESS MEANS/);
  assert.doesNotMatch(prompt,/THE ONE LESSON THAT TRANSFERS/);
  assert.equal(reflection.exploration.seal,report.selection.seal);
  assert.equal(reflection.attribution,undefined);
  assert.equal(reflection.gap,'NO_ISOLATED_EFFECT');
  assert.equal(reflection.noEntry,'Cannot isolate changes');
  assert.deepEqual(reflection.edits.map((e:{line:number})=>e.line),[1,2]);
  call({action:'reflection',baseline,attemptIds,
    suggestion:{noEntry:'Incomplete',edits:reflection.edits.slice(0,1)}},'INVALID_ARGUMENT');
  assert.equal(reflection.proposal,undefined);
  assert.equal(reflection.exploration.attempts[0].components.length,2);
  assert.equal(reflection.exploration.attempts[1].selected,false);
  call({action:'reflection',baseline,attemptIds:['unknown']},'INVALID_ARGUMENT');
  assert.equal(call({action:'reflection_review',reflectionId:reflection.reflectionId}).exploration.attempts.length,3);
});

test('parent checkpoint failure after a revision, plan or trial commit recovers the same references',t=>{
  const {call,project,data,spec,observe,events}=setup(t);
  Object.assign(spec.exploration!,{options:{directions:['invariant']},maxSessions:6});
  const baseline=observe().baseline!;
  const root=path.join(data,'workspaces');
  // Release the database before setup's cleanup hook removes its directory.
  using db=new DatabaseSync(path.join(root,readdirSync(root)[0],'workspace.db'));
  // Fail only the parent's acknowledgement. The preceding child commit stays intact.
  const lostAck=(condition:string,request:OperationInput)=>{
    db.exec(`CREATE TRIGGER lose_ack BEFORE UPDATE ON records
      WHEN OLD.owner='improvement' AND OLD.kind='exploration' AND (${condition})
      BEGIN SELECT RAISE(ABORT,'simulated interruption'); END`);
    try {call(request,'INVALID_RECORD');}
    finally {db.exec('DROP TRIGGER lose_ack');}
    const paused=call({action:'exploration_status',baseline});
    assert.equal(paused.status,'paused');
    assert.equal(paused.reason,'EXPLORATION_WORKER_LOST');
    assert.equal(paused.sessions,events().length);
    return {action:'improvement_resume' as const,project,explorationId:paused.explorationId,segmentId:paused.segmentId};
  };
  const first=lostAck("json_type(OLD.body,'$.pending')='object' AND json_type(NEW.body,'$.pending') IS NULL",
    {action:'improvement_start',baseline,requestId:'test'});
  const change=db.prepare("SELECT id FROM records WHERE kind='change'").get();
  assert.ok(change);
  const pathToChoice='$.report.batches[0].attempts[0]';
  const second=lostAck(`json_type(OLD.body,'${pathToChoice}.evaluationId') IS NULL
    AND json_type(NEW.body,'${pathToChoice}.evaluationId')='text'`,first);
  const plan=db.prepare("SELECT id FROM records WHERE kind='evaluation' AND id<>?").get(baseline.evaluationId);
  assert.ok(plan);
  const third=lostAck(`json_extract(OLD.body,'${pathToChoice}.allocation.closed')=0
    AND json_extract(NEW.body,'${pathToChoice}.allocation.closed')=1`,second);
  const completed=call({action:'evaluation_status',evaluationId:String(plan.id)}).run;
  assert.equal(completed.status,'completed');
  const done=call(third);
  assert.equal(done.batches.length,1);
  assert.equal(done.batches[0].attempts[0].changeId,change.id);
  assert.deepEqual(done.batches[0].attempts[0].verification,completed.candidate);
  assert.equal(done.sessions,6);
  assert.equal(done.sessions,events().length);
  assert.deepEqual(call(third),done);
  assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='change'").get()?.n,1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='evaluation'").get()?.n,2);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'original');
});

test('operation IDs recover committed revisions, plans and lesson drafts without duplicate assets',t=>{
  const {call,project,data,spec,events}=setup(t);
  const operationId='recover.1';
  const create={action:'propose' as const,operationId,project,path:'AGENTS.md',
    expectedSha256:createHash('sha256').update('original').digest('hex'),goal:'Sources',content:'Cite the ledger'};
  const first=call(create);
  assert.deepEqual(call(create),first);
  call({...create,content:'Changed'},'CHANGE_CONFLICT');
  const revise={action:'propose' as const,operationId:'recover.2',changeId:first.changeId,
    activationVersion:first.activationVersion,content:'Cite the monthly ledger'};
  const second=call(revise);
  assert.deepEqual(call(revise),second);
  assert.equal(call(create).revision,first.revision);
  call({...revise,content:'Changed'},'CHANGE_CONFLICT');
  const plan={...spec,operationId};
  const frozen=call(plan).plan;
  assert.deepEqual(call({...plan,source:{line:2,path:'correction.md'}}).plan,frozen);
  call({...plan,model:'another'},'CHANGE_CONFLICT');
  const lesson={action:'lesson_propose' as const,operationId,project,agent:spec.agent,target:spec.target,taskKey:'monthly',
    topic:'sources',practice:'Cite the ledger',counterexample:'Draft',invalidWhen:'No ledger',source:spec.source!};
  const draft=call(lesson).lessons[0];
  assert.deepEqual(call(lesson).lessons[0],draft);
  call({...lesson,topic:'Different'},'CHANGE_CONFLICT');
  const root=path.join(data,'workspaces');
  const folder=path.join(root,readdirSync(root)[0]);
  assert.deepEqual(readdirSync(path.join(folder,'lessons')),[draft.lessonId+'.md']);
  const db=new DatabaseSync(path.join(folder,'workspace.db'),{readOnly:true});
  try {
    for (const kind of ['change','evaluation'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM records WHERE kind=?').get(kind)?.n,1);
  } finally {db.close();}
  assert.deepEqual(events(),[]);
});

test('static agents and unavailable DSH executables never start a task or silently switch to Codex',t=>{
  const {call,project,spec,events,cli,env}=setup(t);
  {
    const agent='claude-code' as const;
    const target='CLAUDE.md';
    const {plan}=call({...standalone(spec),agent,target,blind:undefined,
      criteria:[{id:'answer',purpose:'improve',kind:'artifact',path:'answer.txt'}]});
    assert.equal(plan.status,'blocked');
    assert.equal(plan.capabilityGap,'ISOLATED_EXECUTION_UNAVAILABLE');
    call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'blocked'},'EVALUATION_UNAVAILABLE');
    const {item}=call({action:'case_save',project,target,title:agent,prompt:spec.prompt,criteria:spec.criteria});
    const suite=call({action:'suite_plan',project,agent,model:'fixture',mode:'regression',caseIds:[item.caseId]});
    assert.equal(suite.status,'stopped');
    assert.equal(suite.estimatedSessions,0);
    call({action:'suite_run',project,suiteRunId:suite.suiteRunId,requestId:'blocked'},'EVALUATION_UNAVAILABLE');
    const reflection=call({action:'reflection',project,agent,model:'fixture',source:spec.source!});
    assert.equal(reflection.gap,'ISOLATED_EXECUTION_UNAVAILABLE');
    assert.deepEqual(reflection.attempts,[]);
    assert.equal(suite.rows[0].status,'skipped');
    assert.equal(suite.rows[0].reason,'ISOLATED_EXECUTION_UNAVAILABLE');
    for (const command of ['eval','improve']) {
      const child=spawnSync(process.execPath,[cli[0],command,'report',...command==='improve'?['--case',item.caseId]:[],
        '--agent',agent,'--json'],
        {cwd:project,env,encoding:'utf8',timeout:10000});
      assert.equal(child.status,0,child.stdout+child.stderr);
      const result=JSON.parse(child.stdout);
      assert.equal(result.status,'waiting');
      assert.ok(result.summary.includes('wombat diagnose --agent '+agent)&&result.summary.includes('--agent codex'));
      assert.equal(result.data,undefined);
    }
  }
  {
    const agent='dsh' as const;
    const target='AGENTS.md';
    const {plan:badRoute}=call({...standalone(spec),agent,target,blind:undefined,
      criteria:[{id:'answer',purpose:'improve',kind:'artifact',path:'answer.txt'}]});
    assert.equal(badRoute.status,'blocked');
    assert.equal(badRoute.capabilityGap,'MODEL_PROFILE_UNSUPPORTED');
    const {plan}=call({...standalone(spec),agent,model:'deepseek-official/deepseek-flash',target,blind:undefined,
      criteria:[{id:'answer',purpose:'improve',kind:'artifact',path:'answer.txt'}]});
    assert.equal(plan.status,'blocked');
    assert.equal(plan.capabilityGap,'AGENT_UNAVAILABLE');
    call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'blocked'},'EVALUATION_UNAVAILABLE');
    const {item}=call({action:'case_save',project,target,title:agent,prompt:spec.prompt,criteria:spec.criteria});
    // DSH defers read-only review sessions, so content-graded suites require an explicit reviewerAgent.
    call({action:'suite_plan',project,agent,model:'deepseek-official/deepseek-flash',mode:'regression',caseIds:[item.caseId]},'INVALID_ARGUMENT');
    const reflection=call({action:'reflection',project,agent,model:'deepseek-official/deepseek-flash',source:spec.source!});
    assert.equal(reflection.gap,'ISOLATED_EXECUTION_UNAVAILABLE');
    assert.deepEqual(reflection.attempts,[]);
  }
  assert.deepEqual(events(),[]);
});

test('project Cases bind canonical identity, snapshots, stale paths, revisions and damaged metadata',async t=>{
  const {call,project,data,spec,observe,events,env}=setup(t);
  const queryCli=cliQuery(env,project);
  const before=readdirSync(project);
  spec.exploration!.options={directions:['invariant']};
  const run=observe();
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
  assert.deepEqual(item.provenance,{trial:run.baseline});
  const freeze={...save,inputMode:'frozen_fixture'} as const;
  writeFileSync(path.join(project,'ledger.txt'),'Updated ledger');
  call(save,'CHANGE_CONFLICT');
  call({...freeze,project:twin},'INVALID_ARGUMENT');
  call({...freeze,files:['correction.md']},'INVALID_ARGUMENT');
  call({...freeze,target:'CLAUDE.md'},'INVALID_ARGUMENT');
  const frozen=call(freeze).item;
  assert.deepEqual(frozen.provenance,{trial:run.baseline});
  assert.deepEqual(frozen.inputs.map((file:{path:string})=>file.path),['ledger.txt']);
  const fixtureDir=path.join(workspace,'fixtures',frozen.caseId);
  assert.deepEqual(readdirSync(fixtureDir),[frozen.inputs[0].sha256]);
  assert.equal(readFileSync(path.join(fixtureDir,frozen.inputs[0].sha256),'utf8'),'Frozen values');
  const trace=path.join(workspace,'artifacts','trials',run.baseline!.trialId+'-execution.json');
  const originalTrace=readFileSync(trace);
  const draft={action:'case_draft' as const,project,target:spec.target,agent:spec.agent,model:spec.model,
    mode:'from_correction' as const,fromEvaluationId:save.fromEvaluationId};
  const calls=events().length;
  call({...draft,target:'CLAUDE.md'},'INVALID_ARGUMENT');
  writeFileSync(trace,'damaged');
  call(freeze,'CHANGE_CONFLICT');
  call(draft,'CHANGE_CONFLICT');
  assert.equal(events().length,calls);
  writeFileSync(trace,originalTrace);
  const {action:_,...draftInput}=draft;
  assert.equal(queryCli(nativeArgs({action:'case_draft',...draftInput} as OperationInput,env.HOME!)).draft.title,'Report');
  const drafter=events().at(-1);
  assert.equal(drafter.role,'drafter');
  assert.deepEqual(drafter.data.evidence,{prompt:spec.prompt,failures:run.trials[0].criteria.filter(c=>c.status==='fail')});
  assert.equal(call({action:'case_list',project:twin}).cases.length,0);
  const list=call({action:'case_list',project}).cases;
  assert.equal(list.length,2);
  assert.deepEqual(list[0].stalePaths,['ledger.txt']);
  assert.equal(list[1].health,'ready');
  const preview=call({action:'suite_plan',project,mode:'regression',agent:'codex',model:'fixture'});
  assert.equal(preview.rows[0].reason,'CASE_STALE');
  const batch=call({action:'suite_run',project,suiteRunId:preview.suiteRunId,requestId:'run'},undefined,1);
  assert.equal(batch.rows[1].caseId,frozen.caseId);
  assert.equal(batch.rows[1].status,'completed',JSON.stringify(batch));
  assert.equal(batch.rows[0].comparisons,undefined);
  const count=events().length;
  const {suiteRunId}=preview;
  assert.equal(queryCli(['suite','results',suiteRunId]).length,batch.rows.length);
  queryCli(['eval','--case',frozen.caseId,'--model','fixture','--agent','codex','--dry-run']);
  assert.equal(queryCli(['report',suiteRunId,'--details']).state,batch.status);
  assert.equal(events().length,count);
  const key={project,caseId:item.caseId,revision:item.revision};
  const destination=path.join(path.dirname(project),'public.json');
  const exported={...key,destination};
  const send={action:'case_export',...exported} as const;
  call({...send,destination:path.join(path.dirname(project),'absent','test.json')},'INVALID_ARGUMENT');
  call({...send,revision:'0'.repeat(64)},'CHANGE_CONFLICT');
  assert.equal(existsSync(destination),false);
  queryCli(nativeArgs({action:'case_export',...exported} as OperationInput,env.HOME!));
  const saved=call({action:'case_get',project,caseId:item.caseId}).item;
  assert.deepEqual(JSON.parse(readFileSync(destination,'utf8')),saved);
  call(send,'INVALID_ARGUMENT');
  const copy=destination+'.json';
  call({...send,destination:copy});
  assert.deepEqual(JSON.parse(readFileSync(copy,'utf8')),saved);
  const fresh=queryCli(nativeArgs({action:'case_refresh',...key} as OperationInput,env.HOME!));
  assert.equal(fresh.cases[0].health,'ready');
  call({action:'case_archive',...key},'CHANGE_CONFLICT');
  const edit=queryCli(nativeArgs({action:'case_update',...key,revision:fresh.item.revision,tags:['monthly']} as OperationInput,env.HOME!));
  queryCli(nativeArgs({action:'case_archive',...key,revision:edit.item.revision} as OperationInput,env.HOME!));
  assert.equal(call({action:'case_get',project,caseId:item.caseId}).item.status,'archived');
  assert.deepEqual(readdirSync(project),before);
  const dir=path.join(workspace,'cases');
  const file=path.join(dir,'renamed.yaml');
  renameSync(path.join(dir,readdirSync(dir).find(n=>n.includes(item.caseId))!),file);
  const get={action:'case_get' as const,project,caseId:item.caseId};
  const original=call(get).item;
  const edited=readFileSync(file,'utf8').replace('title: Monthly figures','title: Revised figures');
  writeFileSync(file,edited);
  const current=call(get).item;
  assert.equal(current.title,'Revised figures');
  assert.notEqual(current.revision,original.revision);
  assert.equal(current.revision,createHash('sha256').update(edited).digest('hex'));
  call({action:'case_update',...key,revision:original.revision,title:'Overwrite'},'CHANGE_CONFLICT');
  assert.equal(readFileSync(file,'utf8'),edited);
  cpSync(file,path.join(dir,'duplicate.yaml'));
  call(get,'INVALID_RECORD');
  rmSync(path.join(dir,'duplicate.yaml'));
  rmSync(file);
  call(get,'INVALID_ARGUMENT');
  const db=path.join(workspace,'workspace.db');
  const connection=new DatabaseSync(db);
  connection.exec('PRAGMA user_version=99');
  connection.close();
  const bytes=readFileSync(db);
  call({action:'case_list',project},'INVALID_RECORD');
  assert.deepEqual(readFileSync(db),bytes);
});

test('real task material is immutable when retained, verified on reference and separate from controlled trials',t=>{
  const {project,spec,call,events}=setup(t);
  const material=(name:string,role:'input'|'delivery',retain:boolean)=>({
    path:name,role,retain,sha256:createHash('sha256').update(readFileSync(path.join(project,name))).digest('hex'),
  });
  const input=material('ledger.txt','input',true);
  const delivery=material('correction.md','delivery',false);
  const resolve={action:'task_resolve' as const,project,prompt:spec.prompt,materials:[input,delivery]};
  call({...resolve,materials:[{...input,path:'../other'}]},'INVALID_ARGUMENT');
  call({...resolve,materials:[{...input,sha256:'0'.repeat(64)}]},'WORKSPACE_CONFLICT');
  const task=call(resolve);
  assert.ok(task.gaps.includes('LOADING_UNCONFIRMED'));
  assert.ok(!JSON.stringify(task).includes('Frozen values'));
  const read={action:'task_read' as const,project,taskId:task.taskId};
  const pinned={...read,artifactId:task.materials[0].artifactId};
  rmSync(path.join(project,'ledger.txt'));
  writeFileSync(path.join(project,'correction.md'),'Different content');
  assert.equal(Buffer.from(call(pinned).selected.base64,'base64').toString(),'Frozen values');
  assert.equal(call(read).materials[1].available,false);
  call({...read,artifactId:task.materials[1].artifactId},'WORKSPACE_CONFLICT');
  const other=path.join(project,'other');
  mkdirSync(other);
  call({...read,project:other},'INVALID_ARGUMENT');
  const saved=call({action:'case_save',project,title:'Monthly report',fromTaskId:task.taskId,criteria:spec.criteria});
  assert.equal(saved.item.origin,'task');
  assert.equal(saved.item.inputs.length,1);
  assert.equal(saved.item.inputs[0].sha256,input.sha256);
  assert.equal(saved.cases[0].health,'ready');
  assert.equal(events().length,0);
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',mode:'regression',model:'fixture'});
  const run=call({action:'suite_run',project,suiteRunId,requestId:'replay'});
  assert.equal(run.rows[0].status,'completed',JSON.stringify(run));
  assert.deepEqual(events().find(row=>row.role==='executor').files,['AGENTS.md','ledger.txt']);
  writeFileSync(path.join(saved.workspace,'artifacts','tasks',pinned.artifactId),'corrupted');
  call(pinned,'WORKSPACE_CONFLICT');
});

test('named Suites pin editable cases and inputs, reject damaged snapshots and never fall back to live files',t=>{
  const {call,project,spec}=setup(t);
  const {workspace,item}=call({action:'case_save',project,title:'Invoices',target:spec.target,prompt:spec.prompt,
    criteria:spec.criteria,files:['ledger.txt']});
  const file=path.join(workspace,'suites','monthly.yaml');
  const text='id: monthly\ncaseIds:\n  - '+item.caseId+'\n';
  writeFileSync(file,text);
  const request={action:'suite_plan' as const,project,agent:'codex' as const,mode:'regression' as const,model:'fixture',suiteId:'monthly'};
  const plan=call(request);
  assert.equal(plan.suite.revision,createHash('sha256').update(text).digest('hex'));
  const run=(suiteRunId:string,exit=0)=>call({action:'suite_run',project,suiteRunId,requestId:'start'},undefined,exit);
  const other=call(request);
  writeFileSync(file,'id: monthly\ncaseIds: []\n');
  call(request,'INVALID_RECORD');
  writeFileSync(path.join(project,'ledger.txt'),'Later values');
  rmSync(path.join(workspace,'cases',readdirSync(path.join(workspace,'cases'))[0]));
  const result=run(plan.suiteRunId);
  assert.equal(result.rows[0].status,'completed',JSON.stringify(result));
  const {evaluationId}=result.rows[0].trials[0];
  assert.equal(call({action:'evaluation_status',evaluationId}).plan.inputs[0].sha256,item.inputs[0].sha256);
  writeFileSync(path.join(workspace,'artifacts','snapshots',item.revision,item.inputs[0].sha256),'tampered');
  assert.equal(run(other.suiteRunId,1).reason,'INVALID_RECORD');
});

test('project Cases draft separately and resume a killed Suite, keeping task and reviewer usage separate',async t=>{
  const fixture=setup(t);
  const {call,project,spec,events,data}=fixture;
  const result=call({action:'case_draft',project,agent:'codex',model:'fixture',mode:'from_correction',target:'AGENTS.md',source:spec.source});
  assert.equal(call({action:'case_list',project}).cases.length,0);
  assert.deepEqual(result.draft.files,['ledger.txt']);
  assert.equal(events()[0].role,'drafter');
  assert.ok(!JSON.stringify(events()).includes('unrelated'));
  call({action:'case_save',project,...result.draft,origin:'draft',files:['../outside']},'INVALID_ARGUMENT');
  call({action:'case_save',project,...result.draft,origin:'draft',criteria:spec.criteria});
  const plan=call({action:'suite_plan',project,agent:'codex',mode:'model_upgrade',baselineModel:'before',candidateModel:'after'});
  assert.equal(plan.estimatedSessions,6);
  assert.equal(events().length,1);
  const key={project,suiteRunId:plan.suiteRunId};
  await interrupt(t,fixture,{action:'suite_run',...key,requestId:'start'},'grader','SIGKILL');
  const stopped=call({action:'suite_status',...key});
  assert.equal(stopped.status,'interrupted');
  assert.equal(stopped.sessions,2);
  assert.equal(stopped.rows[0].children[0].spent,2);
  assert.deepEqual(call({action:'suite_status',...key}),stopped);
  const {evaluationId}=stopped.rows[0].children[0];
  const child=call({action:'evaluation_status',evaluationId}).run;
  assert.equal(child.status,'interrupted');
  call({action:'evaluation_resume',evaluationId,runId:child.runId,requestId:'bypass'},'CHANGE_CONFLICT');
  writeFileSync(path.join(project,'ledger.txt'),'Modified after interruption');
  const resume={action:'suite_resume',...key,requestId:'retry'} as const;
  const done=call(resume);
  assert.equal(done.rows[0].status,'completed',JSON.stringify(done));
  assert.equal(done.rows[0].trials[0].trialId,child.trials[0].trialId);
  assert.equal(events().filter(event=>event.role==='executor').length,2);
  assert.equal(done.sessions,5);
  assert.equal(done.usage.execution.total,54);
  assert.equal(done.usage.overhead.total,54);
  const count=events().length;
  assert.deepEqual(call(resume),done);
  assert.equal(events().length,count);
  assert.equal(call({action:'suite_status',...key}).mode,'model_upgrade');
});

test('reviewing a revision returns its diff without writing or starting a session',t=>{
  const {call,project,events}=setup(t);
  const target='.agents/skills/monthly/SKILL.md';
  const content='---\nname: monthly\ndescription: Monthly reports\n---\nSynthetic instructions\n';
  const {changeId,revision}=call({action:'propose',project,path:target,expectedSha256:null,goal:'Monthly reports',content});
  const review=call({action:'change_review',project,changeId,revision});
  assert.match(review.diff,/Synthetic instructions/);
  assert.equal(events().length,0);
  assert.equal(existsSync(path.join(project,target)),false);
});
test('project trials isolate personal files and require a new plan after overlay drift',t=>{
  const {call,env,mode,events,spec,observe}=setup(t);
  const dir=path.join(env.HOME,'.codex');
  mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'AGENTS.md');
  writeFileSync(file,'Personal only');
  mkdirSync(path.join(dir,'skills/wombat'),{recursive:true});
  writeFileSync(path.join(dir,'skills/wombat/SKILL.md'),'---\nname: wombat\ndescription: Host-only guidance.\n---\nNever inject this into a trial.');
  Object.assign(env,{CODEX_HOME:dir});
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

test('project Skill Cases reuse the exact saved prompts without resubmission',t=>{
  const {call,project}=setup(t);
  const target='.claude/skills/monthly/SKILL.md';
  const {changeId,revision}=call({action:'propose',project,path:target,content:'---\nname: monthly\ndescription: Prepare monthly reports\n---\nWrite monthly reports.',expectedSha256:null,goal:'Compare reports'});
  const probes=Array.from({length:24},(_,i)=>({id:'test'+i,kind:'positive' as const,prompt:'Private trigger '+i,split:i<12?'development' as const:'holdout' as const}));
  const req={action:'skill_evaluate',agent:'claude-code',changeId,revision,model:'fixture',cases:probes} as const;
  call({...req,cases:[...probes,probes[0]]},'INVALID_ARGUMENT');
  const record=call(req);
  assert.equal(record.cases.length,24);
  assert.equal(record.stats[0].unconfirmed,12);
  const save={action:'case_save',project,title:'Trigger',fromSkillEvaluationId:record.evaluationId} as const;
  call({...save,probes:probes.map(p=>({...p,prompt:p.prompt+' modified'}))},'INVALID_ARGUMENT');
  assert.deepEqual(call(save).item.probes,probes);
  assert.equal(record.cases[0].prompt,probes[0].prompt);
});

test('project pruning compares one revision under the same model and flags the regression',t=>{
  const {call,project,mode,spec,cli,env}=setup(t);
  mode('monthly');
  const target='.agents/skills/monthly/SKILL.md';
  const content='---\nname: monthly\ndescription: Prepare reports\n---\nMonthly report\n';
  const before=content+'- Check sources\n';
  mkdirSync(path.dirname(path.join(project,target)),{recursive:true});
  writeFileSync(path.join(project,target),before);
  const {changeId,revision}=call({action:'propose',project,path:target,expectedSha256:createHash('sha256').update(before).digest('hex'),content,goal:'Shorten'});
  call({action:'case_save',project,title:'Monthly task',target,prompt:spec.prompt,criteria:spec.criteria});
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',model:'fixture',mode:'harness_pruning',changeId,revision});
  const {rows}=call({action:'suite_run',project,suiteRunId,requestId:'compare'});
  assert.equal(rows[0].comparisons?.[0].outcome,'regressed',JSON.stringify(rows));
  for(const language of ['zh','en']){
    const report=spawnSync(process.execPath,[cli[0],'report',suiteRunId,'--evidence','--json','--lang',language],
      {cwd:project,env,encoding:'utf8',timeout:20000,maxBuffer:2*1024*1024});
    assert.equal(report.status,0,report.stderr+report.stdout);
    const {data}=JSON.parse(report.stdout);
    assert.equal(data.criticalRegressions,1);
    assert.equal(data.revision,revision);
    assert.equal(data.evidence[0].comparisons[0].candidate.trialId,rows[0].trials[1].trialId);
  }
  assert.equal(readFileSync(path.join(project,target),'utf8'),before);
  assert.match(call({action:'change_review',project,changeId,revision}).diff,/Check sources/);
  writeFileSync(path.join(project,target),content);
  const better=call({action:'propose',project,path:target,expectedSha256:createHash('sha256').update(content).digest('hex'),content:before,goal:'Add sources'});
  const plan=call({action:'suite_plan',project,agent:'codex',model:'fixture',mode:'harness_pruning',changeId:better.changeId,revision:better.revision});
  const key={project,suiteRunId:plan.suiteRunId};
  const improved=call({action:'suite_run',...key,requestId:'improve'});
  assert.equal(improved.rows[0].comparisons[0].outcome,'improved');
  assert.equal(call({action:'suite_status',...key}).rows[0].trials[1].trialId,improved.rows[0].trials[1].trialId);
});

test('project workspace initializes once under contention and refuses links into the business project',async t=>{
  const {cli,env,project,data,call}=setup(t);
  const query={action:'case_list',project} as const;
  const parallel=()=>new Promise<string>((resolve,reject)=>{
    const proc=spawn(process.execPath,[...cli,...nativeArgs(query,path.dirname(project))],{env,cwd:project,timeout:15000});
    let text='';
    proc.stdout.on('data',data=>{text+=data;});
    proc.once('error',reject);
    proc.once('close',status=>{
      if (status!==0) return reject(new Error(text));
      try {resolve(JSON.parse(text).workspace);} catch(error){reject(error);}
    });
    proc.stdin.end();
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

test('project Skill drafting is separate from saving the selected probes',t=>{
  const {call,project,mode,events}=setup(t);
  const target='.agents/skills/monthly/SKILL.md';
  const neighbor='.agents/skills/daily/SKILL.md';
  for(const file of [target,neighbor]) {
    mkdirSync(path.dirname(path.join(project,file)),{recursive:true});
    writeFileSync(path.join(project,file),'Synthetic Skill instructions');
  }
  const {draft}=call({action:'case_draft',agent:'codex',model:'fixture',mode:'from_skill',project,target,neighbors:[neighbor]});
  assert.equal(events().filter(e=>e.role==='drafter').length,1);
  assert.equal(draft.probes.length,3);
  assert.equal(call({action:'case_list',project}).cases.length,0);
  call({action:'case_save',project,...draft,origin:'draft'});
  assert.equal(call({action:'case_list',project}).cases.length,1);
});
test('mixed Suite keeps measured review usage separate from missing and zero calls',t=>{
  const {call,project,spec,mode}=setup(t);
  const base={action:'case_save',project,target:'AGENTS.md',prompt:spec.prompt} as const;
  call({...base,title:'File',criteria:[{kind:'artifact',purpose:'preserve',id:'exists',path:'report.txt'}]});
  call({...base,title:'Content',criteria:spec.criteria});
  const run=()=>{
    const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',model:'fixture',mode:'regression'});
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
  const {call,project,env,spec,mode}=setup(t);
  mode('new-skill');
  const file=path.join(env.HOME,'.codex','AGENTS.md');
  mkdirSync(path.dirname(file),{recursive:true});
  writeFileSync(file,'Original personal instructions');
  const target='.agents/skills/monthly/SKILL.md';
  const {changeId,revision,activationVersion}=call({action:'propose',project,path:target,content:'Report monthly figures',expectedSha256:null,goal:'Reports'});
  const {plan}=call({action:'evaluation_plan',changeId,revision,agent:'codex',model:'fixture',prompt:spec.prompt,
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
  const request={action:'case_draft',project,target,agent:'codex',model:'fixture',mode:'from_skill'} as const;
  const {draft}=call(request);
  const save={action:'case_save',project,...draft,origin:'draft'};
  const bad=target.replace('monthly-report','monthly--report');
  call({...request,target:bad},'INVALID_ARGUMENT');
  call({...save,target:bad},'INVALID_ARGUMENT');
  const {item}=call(save);
  assert.equal(item.target,target);
  call({action:'case_save',project,title:'Task',target:'AGENTS.md',prompt:spec.prompt,criteria:spec.criteria});
  const {rows}=call({action:'suite_plan',project,agent:'codex',mode:'regression',model:'fixture'});
  assert.equal(rows.find((r:{target:string})=>r.target===target).reason,'AGENT_LAYOUT_MISMATCH');
  assert.equal(rows.find((r:{target:string})=>r.target==='AGENTS.md').status,'pending');
});

test('pause keeps the in-flight proposal and stop retires the segment across task and detail commands',async t=>{
  const fixture=setup(t);
  const {call,observe,events,mode,spec,cli,env,project}=fixture;
  spec.exploration!.maxConcurrency=1;
  const baseline=observe().baseline!;
  const command=(name:string)=>{
    const child=spawnSync(process.execPath,[cli[0],name,baseline.evaluationId,'--json'],
      {cwd:project,env,encoding:'utf8',timeout:5000});
    assert.equal(child.status,0,child.stdout+child.stderr);
    return JSON.parse(child.stdout).data;
  };
  const start={action:'improvement_start' as const,baseline,requestId:'pause'};
  await interrupt(t,fixture,start,'preserve','cancel',()=>{
    assert.equal(command('pause').status,'running');
    mode('ok');
  });
  const brief=command('status');
  const paused=call({action:'exploration_status',baseline});
  assert.equal(brief.batches,paused.batches.length);
  assert.equal(brief.status,paused.status);
  assert.equal(brief.segmentId,paused.segmentId);
  assert.equal(paused.reason,'PAUSED',JSON.stringify(paused));
  assert.equal(paused.status,'paused');
  assert.deepEqual(paused.batches[0].attempts.map((p:{metadata:{direction:string}})=>p.metadata.direction),['invariant']);
  assert.equal(paused.batches[0].attempts.length,1);
  assert.equal(paused.sessions,events().length);
  call({action:'exploration_stop',baseline,segmentId:'0'.repeat(64)},'CHANGE_CONFLICT');
  const stopped=command('stop');
  assert.equal(stopped.status,'stopped');
  assert.equal(stopped.reason,'STOPPED');
  assert.equal(stopped.batches,paused.batches.length);
  assert.deepEqual(command('resume'),stopped);
  const replay=call({action:'improvement_resume',project:fixture.project,explorationId:paused.explorationId,segmentId:paused.segmentId});
  assert.deepEqual(replay.batches,paused.batches);
  assert.deepEqual({...replay,batches:replay.batches.length},stopped);
  assert.equal(events().length,paused.sessions);
});

test('a graceful pause drains each parallel executor without interrupting its sibling',async t=>{
  const fixture=setup(t);
  const {call,observe,events,mode,spec}=fixture;
  Object.assign(spec.exploration!,{maxConcurrency:2,maxSessions:11});
  const baseline=observe().baseline!;
  const status=()=>call({action:'exploration_status',baseline});
  await interrupt(t,fixture,{action:'improvement_start',baseline,requestId:'both'},'parallel','cancel',()=>{
    call({action:'exploration_pause',baseline,segmentId:status().segmentId});
    mode('ok');
  });
  const paused=status();
  assert.equal(paused.reason,'PAUSED',JSON.stringify(paused));
  assert.equal(paused.sessions,5);
  for (const candidate of paused.batches[0].attempts) {
    const {run}=call({action:'evaluation_status',evaluationId:candidate.evaluationId});
    assert.equal(run.trials[0].status,'completed');
    assert.equal(run.sessions,1);
  }
  const done=call({action:'improvement_resume',project:fixture.project,explorationId:paused.explorationId,segmentId:paused.segmentId});
  assert.equal(done.selection.pool.length,1);
  assert.equal(done.sessions,7);
  assert.equal(events().filter(item=>item.role==='executor').length,4);
});

test('stop interrupts an active evaluation and cannot be resumed',async t=>{
  const fixture=setup(t);
  const {call,spec,events}=fixture;
  const {evaluationId}=call({...standalone(spec),trialTimeoutMs:10000}).plan;
  await interrupt(t,fixture,{action:'evaluation_run',evaluationId,requestId:'start'},'grader','cancel',()=>{
    const {run}=call({action:'evaluation_status',evaluationId});
    call({action:'evaluation_stop',evaluationId,runId:run.runId,segmentId:run.segmentId});
  });
  const {run}=call({action:'evaluation_status',evaluationId});
  assert.equal(run.status,'stopped');
  assert.equal(run.reason,'STOPPED');
  assert.equal(run.recoverable,false);
  assert.equal(run.trials[0].status,'completed');
  call({action:'evaluation_resume',evaluationId,runId:run.runId,requestId:'try'},'CHANGE_CONFLICT');
  assert.equal(events().length,2);
});

test('remote cancellation pauses a selected segment and preserves completed work on explicit resume', async t=>{
  const fixture=setup(t);
  const {call,spec,observe,events,project,cli,env}=fixture;
  spec.trialTimeoutMs=10000;
  spec.exploration!.options={directions:['invariant']};
  const baseline=observe().baseline!;
  const start={action:'improvement_start' as const,baseline,requestId:'first'};
  await interrupt(t,fixture,start,'grader','cancel',()=>{
    const active=call({action:'exploration_status',baseline});
    assert.equal(active.status,'running');
    call({action:'exploration_cancel',baseline,segmentId:'0'.repeat(64)},'CHANGE_CONFLICT');
    const cancel=spawnSync(process.execPath,[cli[0],'cancel',baseline.evaluationId,'--json'],
      {cwd:project,env,encoding:'utf8',timeout:5000});
    assert.equal(cancel.status,0,cancel.stdout+cancel.stderr);
    assert.equal(JSON.parse(cancel.stdout).data.segmentId,active.segmentId);
  });
  const paused=call({action:'exploration_status',baseline});
  assert.equal(paused.status,'paused',JSON.stringify(paused));
  assert.equal(paused.reason,'CANCELLED');
  assert.equal(paused.batches[0].attempts[0].allocation.closed,false);
  assert.equal(paused.sessions,events().length);
  assert.deepEqual(call(start),paused);
  const resume={action:'improvement_resume' as const,project:fixture.project,explorationId:paused.explorationId,segmentId:paused.segmentId};
  const done=call(resume);
  assert.equal(done.status,'stopped',JSON.stringify(done));
  assert.equal(done.batches.length,1);
  assert.equal(done.batches[0].attempts[0].eligible,true);
  assert.equal(done.sessions,events().length);
  assert.ok(done.elapsedMs>=paused.elapsedMs);
  assert.deepEqual(call(resume),done);
  assert.equal(events().filter(e=>e.role==='proposer').length,1);
  assert.equal(events().filter(e=>e.role==='executor').length,2);
});

test('evaluation and suite cancellation cannot restart an old segment or skip grading',async t=>{
  const fixture=setup(t);
  const {call,spec,project,events}=fixture;
  spec.trialTimeoutMs=10000;
  const {evaluationId}=call(standalone(spec)).plan;
  await interrupt(t,fixture,{action:'evaluation_run',evaluationId,requestId:'start'},'grader','cancel',()=>{
    const {run}=call({action:'evaluation_status',evaluationId});
    call({action:'evaluation_cancel',evaluationId,runId:run.runId,segmentId:run.segmentId});
  });
  const {run}=call({action:'evaluation_status',evaluationId});
  assert.equal(run.status,'cancelled');
  assert.equal(run.trials[0].status,'completed');
  const completed=call({action:'evaluation_resume',evaluationId,runId:run.runId,requestId:'retry'}).run;
  assert.notEqual(completed.segmentId,run.segmentId);
  assert.equal(completed.status,'completed');
  assert.equal(completed.trials[0].criteria[0].status,'fail');
  assert.equal(completed.sessions,3);
  call({action:'evaluation_cancel',evaluationId,runId:run.runId,segmentId:run.segmentId},'CHANGE_CONFLICT');
  const {item}=call({action:'case_save',project,target:spec.target,title:'Report',prompt:spec.prompt,criteria:spec.criteria});
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',mode:'regression',model:'fixture',caseIds:[item.caseId]});
  const key={project,suiteRunId};
  await interrupt(t,fixture,{action:'suite_run',...key,requestId:'start'},'grader','cancel',()=>{
    const {segmentId}=call({action:'suite_status',...key});
    call({action:'suite_cancel',...key,segmentId});
  });
  const stopped=call({action:'suite_status',...key});
  assert.equal(stopped.status,'interrupted',JSON.stringify(stopped));
  assert.equal(stopped.reason,'CANCELLED');
  const done=call({action:'suite_resume',...key,requestId:'resume'});
  assert.equal(done.rows[0].status,'completed',JSON.stringify(done));
  assert.equal(done.sessions,3);
  assert.equal(events().filter(e=>e.role==='executor').length,2);
});

test('cancellation between proposals keeps the first draft and the original single-round budget',async t=>{
  const fixture=setup(t);
  const {call,observe,spec,events}=fixture;
  spec.trialTimeoutMs=10000;
  spec.exploration!.maxConcurrency=1;
  const baseline=observe().baseline!;
  const start={action:'improvement_start' as const,baseline,requestId:'first'};
  await interrupt(t,fixture,start,'second','cancel',()=>{
    const {segmentId}=call({action:'exploration_status',baseline});
    call({action:'exploration_cancel',baseline,segmentId});
  });
  const paused=call({action:'exploration_status',baseline});
  assert.equal(paused.status,'paused');
  assert.deepEqual(paused.batches[0].attempts.map((p:{metadata:{direction:string}})=>p.metadata.direction),['invariant']);
  const first=paused.batches[0].attempts[0];
  assert.ok(first.revision);
  assert.equal(events().filter(e=>e.role==='executor').length,1);
  const done=call({action:'improvement_resume',project:fixture.project,explorationId:paused.explorationId,segmentId:paused.segmentId});
  assert.equal(done.batches[0].attempts[0].revision,first.revision);
  assert.equal(done.batches[0].attempts.length,2);
  assert.equal(done.batches.length,2);
  assert.equal(events().filter(e=>e.role==='composer').length,1);
  assert.equal(events().filter(e=>e.role==='proposer'&&e.data.direction==='invariant').length,1);
  assert.equal(events().filter(e=>e.role==='executor').length,4);
  assert.equal(done.sessions,events().length);
});

test('only fresh compositions enter a single anonymous selection across steps', t=>{
  const {call,spec,events,observe}=setup(t);
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'sequential',domain:'office',category:'doc-ops'}});
  const baseline=observe().baseline!;
  const report=call({action:'improvement_start',baseline,requestId:'pool'}) as ExplorationResult;
  assert.equal(report.completedSteps,2,JSON.stringify(report));
  assert.equal(report.controls?.length,1);
  assert.equal(report.selection?.pool.length,2);
  assert.ok(report.selection?.selected);
  assert.equal(events().filter(e=>e.role==='comparator').length,1);
  assert.equal(events().filter(e=>e.role==='executor').length,8);
  assert.equal(report.budget.options?.category,'doc-ops');
  const [selector]=events().filter(e=>e.role==='comparator');
  assert.match(selector.contract,/which of 2 candidate answers/);
  assert.match(selector.contract,/CATEGORY LENS — DOCUMENT OPERATIONS/);
  assert.match(selector.contract,/WHAT CORRECTNESS MEANS FOR THIS WORK/);
  assert.doesNotMatch(selector.contract,/YOUR DIMENSION|history.index|WHAT YOU CAN CHANGE/);
  const [first,last]=events().filter(e=>e.role==='composer');
  assert.match(first.contract,/Compose checkpoint 1, which the next round will build on/);
  assert.match(last.contract,/checkpoint 2 of 2 in a sequential adaptation loop/);
  assert.match(last.contract,/Compose THE FINAL harness, from the WHOLE history/);
  assert.match(last.contract,/does not restore the original harness/);
  const calls=events().length;
  assert.deepEqual(call({action:'exploration_status',baseline}).selection,report.selection);
  assert.equal(events().length,calls);
});

test('selector retries only the frozen comparison, then status verifies its seal',t=>{
  const {call,spec,mode,events,observe,data}=setup(t);
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'parallel',domain:'web',category:'page-interaction'}});
  mode('bad-selector');
  const baseline=observe().baseline!;
  const pending=call({action:'improvement_start',baseline,requestId:'select'});
  assert.equal(pending.reason,'COMPARISON_UNAVAILABLE',JSON.stringify(pending));
  assert.equal(pending.pendingSelection.attempts.length,2);
  const before=events().length;
  mode('ok');
  const done=call({action:'improvement_resume',project:spec.project,explorationId:pending.explorationId,segmentId:pending.segmentId});
  assert.equal(done.selection.attempts.length,3);
  const contracts=events().filter(e=>e.role==='comparator').map(e=>e.contract);
  assert.equal(new Set(contracts).size,1);
  assert.match(contracts[0],/CATEGORY LENS — PAGE INTERACTION/);
  assert.match(contracts[0],/0. DOES IT WORK/);
  assert.match(done.selection.seal,/^[a-f0-9]{64}$/);
  assert.deepEqual(events().slice(before).map(row=>row.role),['comparator']);
  assert.equal(done.sessions,events().length);
  const dir=path.join(data,'workspaces');
  const db=new DatabaseSync(path.join(dir,readdirSync(dir)[0],'workspace.db'));
  try {
    const result=db.prepare("DELETE FROM records WHERE owner='evaluation' AND kind='comparison'").run();
    assert.equal(result.changes,1);
  } finally {db.close();}
  call({action:'exploration_status',baseline},'CHANGE_UNVERIFIED');
  assert.equal(events().length,before+1);
});

test('parallel batches start all allowed roles and complete two steps in exactly fifteen sessions',t=>{
  const {call,spec,mode,events,observe}=setup(t);
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'parallel'},maxConcurrency:4,maxSessions:15});
  mode('barrier');
  const baseline=observe().baseline!;
  const done=call({action:'improvement_start',baseline,requestId:'barrier'});
  assert.equal(done.completedSteps,2,JSON.stringify(done));
  assert.equal(done.sessions,15);
  assert.equal(events().length,15);
  assert.equal(done.selection.pool.length,2);
  assert.equal(new Set(done.selection.pool.map((ref:{trialId:string})=>ref.trialId)).size,2);
  const composers=events().filter(e=>e.role==='composer');
  assert.deepEqual(composers[0].history,composers[1].history);
  assert.equal(composers[0].contract,composers[1].contract);
  assert.match(composers[0].contract,/2 rollouts under the unmodified harness, and 4 candidate harnesses/);
  assert.match(composers[0].contract,/Agreement is support, not independent proof/);
  assert.match(composers[0].contract,/Resolve the overlaps rather than concatenating/);
  assert.doesNotMatch(composers[0].contract,/sequential adaptation loop/);
  assert.equal(composers[0].history.batches.length,1);
  assert.equal(composers[0].history.batches[0].candidates.length,4);
});

test('a mandatory missing content file cannot win on the strength of an attachment',t=>{
  const {spec,observe,call}=setup(t);
  spec.criteria.push({id:'main',kind:'content',purpose:'preserve',path:'required.txt',rubric:'Deliver the main document'});
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'missing-main'});
  assert.equal(result.selection.reason,'NO_DELIVERY');
  assert.equal(result.selection.excluded[0].reason,'MANDATORY_CHECK_FAILED');
  assert.equal(result.selection.selected,undefined);
});

test('anonymous selection sees rendered frozen PDF inputs, never raw bytes',
    {skip:process.platform!=='darwin'||!process.env.WOMBAT_TEST_PDFTOTEXT},t=>{
  const {project,spec,mode,observe,call,env}=setup(t);
  const stream='BT /F1 12 Tf 24 96 Td (Rendered source) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf='%PDF-1.4\n%\xff\xff\xff\xff\n',table='xref\n0 6\n0000000000 65535 f \n';
  for (const [i,object] of objects.entries()) {
    table+=String(pdf.length).padStart(10,'0')+' 00000 n \n';
    pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n';
  }
  pdf+=table+'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n'+pdf.length+'\n%%EOF\n';
  writeFileSync(path.join(project,'source.pdf'),pdf,'latin1');
  spec.files=['ledger.txt','source.pdf'];
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'sequential'}});
  spec.requires=['pdftotext'];
  Object.assign(env,{WOMBAT_TOOLS:JSON.stringify({pdftotext:process.env.WOMBAT_TEST_PDFTOTEXT})});
  mode('pdf');
  const run=observe();
  const baseline=run.baseline!;
  const {plan}=call({action:'evaluation_status',evaluationId:baseline.evaluationId});
  assert.equal(run.trials[0].trace?.environmentSha256,plan.environment.fingerprint);
  const result=call({action:'improvement_start',baseline,requestId:'pdf'});
  assert.equal(result.reason,'DELIVERY_SELECTED');
  assert.equal(result.selection.pool.length,2);
});

test('anonymous selection stops on a binary source without a verified view',t=>{
  const {project,spec,observe,call}=setup(t);
  const file=path.join(project,'source.pdf');
  writeFileSync(file,Buffer.from([0,1,2,3]));
  spec.files=['ledger.txt','source.pdf'];
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'sequential'}});
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'pdf'});
  assert.equal(result.reason,'ANONYMITY_UNAVAILABLE');
  assert.ok(!result.selection);
});

test('identity in a delivery prevents anonymous comparison without sealing a winner',t=>{
  const {spec,observe,mode,call,events}=setup(t);
  mode('identity');
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'parallel'}});
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'identity'});
  assert.equal(result.reason,'ANONYMITY_UNAVAILABLE');
  assert.equal(result.status,'paused');
  assert.equal(result.selection,undefined);
  assert.ok(!events().some(e=>e.role==='comparator'));
});

test('a short step while preparing extra controls yields a resumable exploration',t=>{
  const {spec,observe,call}=setup(t);
  Object.assign(spec.exploration!,{steps:2,options:{strategy:'sequential'}});
  const baseline=observe().baseline!;
  const result=call({action:'improvement_start',baseline,requestId:'short-control',stepBudgetMs:1000});
  assert.equal(result.status,'paused');
  assert.equal(result.reason,'STEP_BUDGET_TOO_SMALL');
  const done=call({action:'improvement_resume',project:spec.project,explorationId:result.explorationId,segmentId:result.segmentId});
  assert.equal(done.completedSteps,2);
  assert.equal(done.runState.status,'completed');
});

test('concurrent advice resumes the missing slot without spending again on its accepted sibling',async t=>{
  const fixture=setup(t);
  const {spec,observe,call,events}=fixture;
  spec.trialTimeoutMs=10000;
  spec.exploration!.maxConcurrency=2;
  const baseline=observe().baseline!;
  await interrupt(t,fixture,{action:'improvement_start',baseline,requestId:'concurrent'},'concurrent-advice','cancel',()=>{
    const {segmentId}=call({action:'exploration_status',baseline});
    call({action:'exploration_cancel',baseline,segmentId});
  });
  const paused=call({action:'exploration_status',baseline});
  const done=call({action:'improvement_resume',project:fixture.project,explorationId:paused.explorationId,segmentId:paused.segmentId});
  assert.equal(done.batches[0].attempts.length,2);
  assert.equal(events().filter(e=>e.role==='proposer' && e.data.direction==='invariant').length,1);
  assert.equal(done.sessions,events().length);
});

test('native lesson application isolates the verified line and validates transfer without model reviews',t=>{
  const {cli,env,project,events,mode}=setup(t);
  mode('holdout');
  const execute=(args:string[],code=0)=>{
    const child=spawnSync(process.execPath,[cli[0],...args,'--json'],{cwd:project,env,encoding:'utf8',timeout:20000});
    assert.ifError(child.error);
    assert.equal(child.status,code,child.stdout+child.stderr);
    return JSON.parse(child.stdout).data;
  };
  const args=['compare','--save-plan','--agent','codex','--model','fixture','--task-key','monthly',
    '--task','Prepare a report','--change','next.md','--input','ledger.txt','--artifact','report.txt','--artifact-sha256',
    createHash('sha256').update('Monthly figures\nSources ledger').digest('hex')];
  const start=(...extra:string[])=>{
    const plan=execute([...args,...extra]).plan;
    assert.equal(plan.trialTimeoutMs,120000);
    const run=execute(['resume',plan.evaluationId]).run;
    assert.equal(run.status,'completed');
    assert.equal(run.usage.overhead.total,0);
    return plan.evaluationId;
  };
  writeFileSync(path.join(project,'next.md'),'original\nAdd sources.\n');
  const first=start();
  const draft=execute(['lesson','suggest','--from',first,'--topic','citations','--practice','Include evidence',
    '--counterexample','Formatting','--invalid-when','Missing ledger']).lessons[0];
  const reference=['--lesson',draft.lessonId,'--lesson-revision',draft.revision];
  writeFileSync(path.join(project,'ledger.txt'),'Independent material');
  writeFileSync(path.join(project,'next.md'),'original\nKeep figures.\n');
  execute([...args,...reference,'--apply-lesson'],1);
  execute(['lesson','confirm',draft.lessonId,'--revision',draft.revision]);
  const control=start();
  const referenceOnly=execute([...args,...reference]).plan;
  assert.equal(execute(['report',referenceOnly.evaluationId]).lessons[0].application,'reference');
  const treatment=start(...reference,'--apply-lesson');
  assert.equal(execute(['report',treatment]).lessons[0].application,'candidate');
  const test=execute(['lesson','test',draft.lessonId,'--revision',draft.revision,'--control',control,'--treatment',treatment]);
  assert.equal(test.impact,'improved');
  assert.equal(test.lessons[0].status,'pending');
  assert.deepEqual(events().map(e=>e.role),Array(6).fill('executor'));
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'original');
  assert.equal(readFileSync(path.join(project,'next.md'),'utf8'),'original\nKeep figures.\n');
});

test('a required command failure skips content and blind calls on a rejected candidate',t=>{
  const {call,project,spec,events}=setup(t);
  const change=call({action:'propose',project,path:spec.target,goal:'Check the report',content:'Add sources.',
    expectedSha256:createHash('sha256').update('original').digest('hex')});
  const {plan}=call({...comparisonFields(spec),changeId:change.changeId,revision:change.revision,
    criteria:[...spec.criteria,{kind:'command',id:'test',purpose:'preserve',command:'npm test'}]});
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'gated'});
  assert.equal(run.status,'completed');
  const candidate=run.trials.find((t:{specId:string})=>t.specId==='candidate');
  assert.equal(candidate.criteria[0].status,'unconfirmed');
  assert.equal(candidate.criteria.at(-1).status,'fail');
  assert.equal(run.blind.gap,'DETERMINISTIC_CHECK_FAILED');
  assert.deepEqual(events().map(e=>e.role),['executor','grader','executor']);
});

test('CLI comparison freezes inputs, reports coverage and reuses a verified case',async t=>{
  const {cli,env,project,events}=setup(t);
  const queryCli=cliQuery(env,project);
  const execute=(args:string[],code=0,effects?:string)=>{
    const child=spawnSync(process.execPath,[cli[0],...args,'--json'],{cwd:project,
      env:{...env,WOMBAT_ALLOWED_EFFECTS:effects},encoding:'utf8',timeout:20000});
    assert.ifError(child.error);
    assert.equal(child.status,code,child.stdout+child.stderr);
    return JSON.parse(child.stdout);
  };
  const model=['--save-plan','--agent','codex','--model','fixture'];
  const original=readFileSync(path.join(project,'AGENTS.md'),'utf8');
  writeFileSync(path.join(project,'next.md'),original+'\nInclude sources.\n');
  writeFileSync(path.join(project,'comparison.yaml'),[
    'task: Prepare report.txt','inputs: [ledger.txt]','target: AGENTS.md','change: next.md','artifact: report.txt',
  ].join('\n'));
  const missing=execute(['eval','Monthly report',...model],1);
  assert.equal(missing.data.code,'NO_MATCHING_CASES');
  assert.equal(missing.next.operation,'case.list');
  const preview=execute(['compare','--file','comparison.yaml',...model]);
  const {evaluationId,changeId}=preview.data.plan;
  assert.equal(preview.data.plan.mode,'compare');
  assert.equal(execute(['report',evaluationId]).data.passRate,null);
  assert.equal(execute(['resume',evaluationId],1,'read').data.code,'POLICY_DENIED');
  Object.assign(env,{WOMBAT_ALLOWED_MODELS:'other'});
  assert.equal(execute(['resume',evaluationId],1).data.code,'POLICY_DENIED');
  Reflect.deleteProperty(env,'WOMBAT_ALLOWED_MODELS');
  Object.assign(env,{WOMBAT_MAX_SESSIONS:'1'});
  assert.equal(execute(['resume',evaluationId],1).data.code,'POLICY_DENIED');
  Reflect.deleteProperty(env,'WOMBAT_MAX_SESSIONS');
  assert.deepEqual(events(),[]);
  const completed=execute(['resume',evaluationId]);
  assert.equal(completed.data.run.status,'completed');
  assert.equal(events().length,2);
  assert.equal(execute(['report',evaluationId,'--usage']).data.passRate,1);
  const audited=execute(['report',evaluationId,'--evidence']).data;
  assert.equal(audited.changeId,changeId);
  const stored=execute(['eval','status','--evaluation-id',evaluationId]);
  assert.equal(audited.revision,stored.plan.revision);
  assert.equal(audited.criticalRegressions,0);
  assert.equal(audited.evidence.trials.length,2);
  assert.equal(audited.evidence.trials[1].trialId,stored.run.trials[1].trialId);
  assert.equal(audited.evidence.promptSha256,stored.plan.promptSha256);
  const item=execute(['case','save','--from',evaluationId,'--name','Report']).data;
  const again=execute(['compare','--case',item.caseId,'--change',changeId,...model]);
  assert.equal(again.data.changeId,changeId);
  assert.equal(again.data.rows.length,1);
  const saved=execute(['suite','create','reports','--cases',item.caseId]);
  assert.equal(saved.data.suite.id,'reports');
  for (const [flag,key,count] of [['--case',item.caseId,3],['--suite','reports',5]] as const) {
    const args=['compare',flag,key,'--change',changeId,...model.slice(1),'--repetitions',String(count)];
    const dry=execute([...args,'--dry-run']).data;
    const planned=execute([...args,'--save-plan']).data;
    assert.equal(dry.estimated,planned.estimatedSessions);
    assert.equal(dry.repetitions,count);
    assert.equal(dry.revision,planned.revision);
    assert.deepEqual(dry.tasks,['Report · AGENTS.md']);
    const host=queryCli([...args,'--revision',audited.revision,'--dry-run']);
    assert.deepEqual(dry.rows,host.rows);
    assert.deepEqual(host.rows,[{caseId:item.caseId,revision:item.revision,title:'Report',target:'AGENTS.md',repetitions:count}]);
    assert.equal(planned.rows.length,count);
    assert.ok(planned.rows.every((r:typeof host.rows[number])=>r.caseId===item.caseId&&r.target==='AGENTS.md'&&r.repetitions===count));
  }
  assert.equal(events().length,2,'Preview and planning must never dispatch a trial');
  for(const lang of ['zh','en']){
    const help=execute(['compare','--help','--lang',lang]);
    assert.match(help.help,/--repetitions 1\|3\|5/);
    assert.match(help.examples[0],/--suite api-checks .*--repetitions 3 --dry-run/);
  }
  const wrong=execute(['case','save','--task','Write report.txt','--input','ledger.txt',
    '--target','CLAUDE.md','--artifact','report.txt']).data;
  for(const mode of ['--dry-run','--save-plan']){
    const error=execute(['compare','--case',wrong.caseId,'--change',changeId,...model.slice(1),mode],1);
    assert.equal(error.data.code,'NO_MATCHING_CASES');
    assert.equal(error.next.operation,'case.list');
  }
  execute(['compare','--suite','reports','--change',changeId,...model.slice(1),'--repetitions','2','--dry-run'],1);
  execute(['compare','--task','Prepare report.txt','--artifact','report.txt','--change',changeId,
    ...model.slice(1),'--repetitions','3','--dry-run'],1);
  assert.equal(events().length,2);
  const planned=execute(['suite','run','reports',...model,'--trial-timeout-ms','45000','--timeout-ms','90000']).data;
  assert.equal(planned.trialTimeoutMs,45000);
  assert.equal(planned.timeoutMs,90000);
  const suite=planned.suiteRunId;
  assert.equal(execute(['resume',suite]).data.status,'completed');
  assert.equal(execute(['suite','results',suite,'--failed']).data.length,0);
  const row=execute(['report',suite,'--evidence']).data.evidence[0];
  assert.equal(row.caseRevision,item.revision);
  assert.equal(row.repetition,1);
  assert.equal(row.caseId,item.caseId);
  assert.ok(row.trials[0].trialId);
  const diff=execute(['suite','diff',suite,suite]).data;
  assert.equal(diff[0].before,'pass');
  assert.deepEqual(queryCli(['suite','diff',suite,suite]),diff);
  assert.deepEqual(queryCli(['suite','results',suite,'--failed']),[]);
  assert.deepEqual(queryCli(['report',suite,'--evidence']).evidence[0],row);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),original);
});

test('preview warns at seven versus six, blocks an impossible pair and never grades an unstarted plan',t=>{
  const {cli,env,project,events}=setup(t);
  const run=(args:string[],code=0)=>{
    const child=spawnSync(process.execPath,[cli[0],...args,'--json'],{cwd:project,env,encoding:'utf8',timeout:15000});
    assert.ifError(child.error);
    assert.equal(child.status,code,child.stdout+child.stderr);
    return JSON.parse(child.stdout);
  };
  const item=run(['case','save','--task','Write report.txt','--input','ledger.txt','--target','AGENTS.md',
    '--expect','Cite the ledger','--preserve','Keep totals']).data;
  const model=['--save-plan','--agent','codex','--model','fixture'];
  const preview=run(['improve','Add sources','--case',item.caseId,...model,'--mode','full','--sessions','6']);
  assert.deepEqual(preview.budget,{minimum:1,estimated:7,allowed:6,warning:'INSUFFICIENT_BUDGET'});
  assert.match(preview.summary,/INSUFFICIENT_BUDGET/);
  assert.equal(run(['report',preview.data.plan.evaluationId]).data.passRate,null);
  writeFileSync(path.join(project,'candidate.md'),'Add sources.');
  const compare=['compare','--task','Write report.txt','--input','ledger.txt',
    '--change','candidate.md','--expect','Cite the ledger','--preserve','Keep totals',...model];
  const pair=run(compare);
  assert.equal(pair.data.plan.criteria.length,2);
  assert.equal(pair.data.plan.reviewerModel,'fixture');
  assert.equal(run([...compare,'--sessions','1'],1).data.code,'INSUFFICIENT_BUDGET');
  assert.equal(run(['suite','create','partial','--cases',item.caseId+',absent'],1).data.code,'NO_MATCHING_CASES');
  assert.deepEqual(events(),[]);
});

function taskCliFixture(t:TestContext) {
  const fixture=setup(t);
  const {project,env,cli}=fixture;
  const cwd=path.dirname(project);
  const invoke=(args:string[],status=0)=>{
    const child=spawnSync(process.execPath,[...cli,...args,'--json'],{cwd,env,encoding:'utf8',timeout:25000});
    assert.ifError(child.error);
    assert.equal(child.status,status,child.stdout+child.stderr);
    return JSON.parse(child.stdout);
  };
  const command=(args:string[],status=0)=>invoke([...args,'--project',project],status);
  const follow=(next:{action:string;arguments:string[]},status=0)=>invoke([next.action,...next.arguments],status);
  return {...fixture,command,invoke,follow,cwd,models:['--save-plan','--agent','codex','--model','fixture']};
}

test('read-only previews and saved suites use the same case health and budget',t=>{
  const {command,project,events}=taskCliFixture(t);
  const item=command(['case','save','--task','Write report.txt','--input','ledger.txt',
    '--target','AGENTS.md','--expect','Cite the ledger']).data;
  command(['suite','create','reports','--cases',item.caseId]);
  const options=['--agent','codex','--model','fixture','--repetitions','3'];
  for (const stale of [false,true]) {
    if (stale) writeFileSync(path.join(project,'ledger.txt'),'changed source');
    for (const args of [['eval','--case',item.caseId],['suite','run','reports']]) {
      const preview=command([...args,...options,'--dry-run']).data;
      const plan=command([...args,...options,'--save-plan']).data;
      assert.equal(preview.estimated,stale?0:9);
      assert.equal(preview.estimated,plan.estimatedSessions);
      assert.equal(preview.skipped?.[0],plan.rows[0].reason);
      if (stale) assert.deepEqual(preview.skipped,['CASE_STALE']);
    }
  }
  assert.deepEqual(events(),[]);
});

test('CLI previews locally, runs directly, and pins reports to their project',t=>{
  const {command,project,events,spec,call}=taskCliFixture(t);
  const settings=['--agent','codex','--model','fixture'];
  const original=readFileSync(path.join(project,'AGENTS.md'),'utf8');
  writeFileSync(path.join(project,'next.md'),original+'\nInclude sources.\n');
  const compare=['compare','--change','next.md','--task','Prepare report.txt','--artifact','report.txt',...settings];
  const item=call({action:'case_save',project,title:'Monthly report',prompt:spec.prompt,
    criteria:spec.criteria,target:spec.target,files:['ledger.txt']}).item;
  command(['suite','create','monthly','--cases',item.caseId]);
  const evaluate=['eval','--case',item.caseId,...settings];
  const quick=['improve','Include sources','--case',item.caseId,...settings];
  for(const args of [compare,evaluate,quick,['suite','run','monthly',...settings],['improve','Include sources',...settings]]){
    const preview=command([...args,'--dry-run']);
    assert.equal(preview.data.dryRun,true);
    assert.ok(!preview.next&&!preview.references);
  }
  command([...compare,'--dry-run','--save-plan'],1);
  assert.deepEqual(events(),[]);
  const paired=command(compare);
  assert.equal(paired.data.run.status,'completed');
  assert.equal(events().length,2);
  const ref=paired.references[0];
  for(const flag of ['tasks','diff','evidence','usage','details']){
    const detail=command(['report',ref,'--'+flag]);
    assert.ok(detail.data[flag==='details'?'diff':flag],flag);
  }
  const fromDiff=command(['report',ref,'--diff']).references[0];
  assert.match(fromDiff,/^C[a-f0-9]{10}$/);
  const traced=command(['report',fromDiff,'--evidence']).data;
  assert.equal(traced.runId,paired.data.run.runId);
  assert.equal(traced.revision,paired.data.plan.revision);
  command(['report',fromDiff,'--run',paired.data.run.runId],1);
  command(['report',fromDiff,'--project',path.dirname(project)],1);
  command(['report',ref,'--diff','--tasks'],1);
  assert.match(ref,/^R[a-f0-9]{10}$/);
  assert.equal(command(['report',ref]).data.runId,paired.data.run.runId);
  assert.equal(command(['status',ref]).data.run.runId,paired.data.run.runId);
  for(const args of [evaluate,['suite','run','monthly',...settings],['compare','--suite','monthly','--change',paired.data.plan.changeId,...settings],
      ['compare','--case',item.caseId,'--change',paired.data.plan.changeId,...settings,'--repetitions','3'],
      ['compare','--suite','monthly','--change',paired.data.plan.changeId,...settings,'--repetitions','5']]){
    const previous=events().length;
    const dry=command([...args,'--dry-run']).data;
    assert.equal(events().length,previous);
    const run=command(args);
    assert.equal(dry.estimated,run.data.estimatedSessions);
    assert.equal(dry.repetitions,run.data.rows.length);
    assert.deepEqual(dry.tasks,[run.data.rows[0].title+' · '+run.data.rows[0].target]);
    if(args[0]==='compare')for(const row of run.data.rows){
      assert.equal(row.caseId,dry.rows[0].caseId);
      assert.equal(row.revision,dry.rows[0].revision);
      assert.equal(row.target,dry.rows[0].target);
      assert.equal(row.repetitions,dry.rows[0].repetitions);
    }
    assert.equal(run.data.status,'completed');
    assert.equal(command(['report',run.references[0]]).data.state,'completed');
  }
  const result=command(quick);
  assert.notEqual(result.next?.operation,'resume');
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),original);
});

test('diagnosis evidence reaches Quick and Full proposers but never the independent Case executor',t=>{
  const {command,follow,project,env,models,spec,call,events,cwd}=taskCliFixture(t);
  Object.assign(env,{CODEX_HOME:cwd});
  const dir=path.join(cwd,'sessions');
  mkdirSync(dir);
  const rows=[
    {type:'session_meta',payload:{id:'session',cwd:project}},
    {type:'event_msg',payload:{type:'user_message',message:'Run tests. PRIVATE_MARKER'}},
    {type:'response_item',payload:{type:'function_call',call_id:'one',arguments:'{"cmd":"npm test"}'}},
    {type:'event_msg',payload:{type:'exec_command_end',call_id:'one',exit_code:1}},
  ];
  writeFileSync(path.join(dir,'report.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  const {data}=command(['diagnose','--agent','codex','--rule','workflow.entry','--source-ref','report.jsonl#1']);
  const issue=data.issues[0],ref=data.diagnosisId+':'+issue.id;
  const {item}=call({action:'case_save',project,title:'Report',prompt:spec.prompt,criteria:spec.criteria,target:spec.target,files:spec.files});
  for(const mode of ['quick','full']){
    const plan=command(['improve','Add sources','AGENTS.md','--from-issue',ref,'--case',item.caseId,
      ...models,'--mode',mode,'--improver-agent','current']);
    const waiting=follow(plan.next);
    assert.equal(waiting.status,'waiting',JSON.stringify(waiting).slice(0,400));
    const input=JSON.parse(readFileSync(waiting.data.handoff.inputPath,'utf8'));
    assert.equal(input.role,'proposer');
    assert.ok(waiting.data.gaps.includes('ISSUE_REPRODUCTION_UNVERIFIED'));
    assert.equal(input.data.operators.program,data.program);
    assert.equal(input.data.operators.issue,'issue/'+data.diagnosisId+'/'+issue.id);
    const refFile=input.data.evidence.find((e:{id:string})=>e.id===input.data.operators.issue).observation;
    const saved=JSON.parse(readFileSync(path.resolve(path.dirname(waiting.data.handoff.inputPath),refFile),'utf8'));
    const finding=saved.evidence.find((e:{id:string})=>e.id===input.data.operators.issue);
    assert.equal(JSON.parse(finding.observation).description,'Run tests. PRIVATE_MARKER');
    assert.ok(events().some(e=>e.role==='executor'));
    assert.ok(!JSON.stringify(events().filter(e=>e.role==='executor')).includes(data.diagnosisId));
  }
});

test('blocked trials, partial suites and failed criteria have distinct CLI outcomes',t=>{
  const {command,models,project,events,env,cwd}=taskCliFixture(t);
  Object.assign(env,{WOMBAT_TOOLS:JSON.stringify({pdfinfo:path.join(cwd,'missing','bin','pdfinfo')})});
  writeFileSync(path.join(project,'next.md'),'Include sources');
  const task=['--task','Write report.txt','--input','ledger.txt','--artifact','report.txt'];
  const compare=['compare',...task,'--change','next.md',...models];
  const blocked=command([...compare,'--requires','pdfinfo'],1);
  assert.equal(blocked.status,'blocked');
  assert.equal(blocked.data.plan.capabilityGap,'ENVIRONMENT_UNAVAILABLE');
  assert.match(blocked.data.plan.environmentError,/Task requires pdfinfo/);
  assert.equal(blocked.data.outcomes.executed,0);
  const change=blocked.data.plan.changeId;
  const save=['case','save',...task,'--target','AGENTS.md'];
  const item=command([...save,'--name','blocked','--requires','pdfinfo']).data;
  const pair=command(['compare','--case',item.caseId,'--change',change,...models]);
  const id=pair.data.suiteRunId;
  const stopped=command(['resume',id],1);
  assert.equal(stopped.status,'blocked');
  assert.equal(stopped.data.status,'stopped');
  assert.equal(stopped.data.runState.status,'failed');
  assert.equal(stopped.data.reason,'ENVIRONMENT_UNAVAILABLE');
  assert.match(stopped.data.rows[0].environmentError,/Case requires pdfinfo/);
  assert.equal(stopped.data.sessions,0);
  assert.equal(stopped.data.outcomes.planned,1);
  assert.equal(stopped.data.outcomes.executed,0);
  assert.equal(stopped.data.outcomes.conclusive,0);
  assert.equal(stopped.data.outcomes.passRate,null);
  assert.equal(stopped.data.outcomes.verdict,'inconclusive');
  assert.equal(command(['status',id,'--brief']).status,'blocked');
  assert.equal(command(['report',id]).data.execution,'blocked');
  assert.equal(command(['suite','results',id,'--failed']).data[0].reason,'ENVIRONMENT_UNAVAILABLE');
  assert.deepEqual(events(),[]);
  const good=command([...save,'--name','working']).data;
  command(['suite','create','mixed','--cases',[item.caseId,good.caseId].join(',')]);
  const mixed=command(['suite','run','mixed',...models]).data.suiteRunId;
  const partial=command(['resume',mixed],1);
  assert.equal(partial.status,'partial');
  assert.equal(partial.data.sessions,1);
  assert.equal(partial.data.outcomes.executed,1);
  assert.equal(partial.data.outcomes.planned,2);
  assert.equal(partial.data.outcomes.passed,1);
  assert.equal(partial.data.outcomes.passRate,null);
  assert.equal(partial.data.outcomes.verdict,'inconclusive');
  assert.ok(!JSON.stringify(partial.data.rows[1]).includes('pdfinfo'));
  assert.equal(command(['report',mixed]).data.execution,'partial');
  const missing=command(['case','save','--task','Write report.txt','--target','AGENTS.md','--artifact','absent.txt']).data;
  const plan=command(['eval','--case',missing.caseId,...models]);
  const failed=command(['resume',plan.data.suiteRunId]);
  assert.equal(failed.status,'completed');
  assert.equal(failed.data.outcomes.verdict,'failed');
  assert.equal(failed.data.outcomes.passRate,0);
});

test('mandatory checks drive task and suite rates, filters, diffs and summaries',t=>{
  const {call,command,models,follow,project}=taskCliFixture(t);
  const {item}=call({action:'case_save',project,title:'Report',target:'AGENTS.md',prompt:'Write report.txt',
    files:['ledger.txt'],criteria:[{id:'delivery',purpose:'improve',kind:'artifact',path:'report.txt'},
      {id:'extra',purpose:'improve',kind:'artifact',path:'extra.txt',mandatory:false}]});
  const preview=command(['eval','--case',item.caseId,...models]);
  const id=preview.data.suiteRunId;
  const completed=follow(preview.next);
  assert.equal(completed.data.outcomes.passRate,1);
  assert.equal(completed.data.outcomes.planned,1);
  const report=command(['report',id]).data;
  assert.equal(report.unit,'criterion');
  assert.equal(report.passRate,1);
  assert.equal(report.failed,0);
  const results=command(['suite','results',id]).data;
  assert.equal(results[0].criteria[1].status,'fail');
  assert.deepEqual(command(['suite','results',id,'--failed']).data,[]);
  assert.equal(command(['suite','diff',id,id]).data[0].before,'pass');
  writeFileSync(path.join(project,'ledger.txt'),'Changed');
  assert.deepEqual(command(['case','show',item.caseId,'--fields','title']).data,{title:'Report'});
  const shown=command(['case','show',item.caseId,'--fields','health,stalePaths']).data;
  assert.equal(shown.health,'stale');
  assert.deepEqual(shown.stalePaths,['ledger.txt']);
  assert.deepEqual(shown.stalePaths,command(['case','list']).data[0].stalePaths);
});

test('reruns require one explicit source across status, report, case and lesson commands',t=>{
  const {call,command,models,follow,project,invoke,events}=taskCliFixture(t);
  writeFileSync(path.join(project,'next.md'),'Include sources');
  const preview=command(['compare','--task','Write report.txt','--input','ledger.txt',
    '--change','next.md','--artifact','report.txt',...models]);
  const {evaluationId}=preview.data.plan;
  const first=follow(preview.next).data.run.runId;
  const second=call({action:'evaluation_rerun',evaluationId,requestId:'again'}).run.runId;
  const count=events().length;
  for (const args of [['status',evaluationId],['report',evaluationId],['case','save','--from',evaluationId],
      ['lesson','suggest','--from',evaluationId]]) {
    assert.deepEqual(command(args,1).data.runs,[first,second]);
  }
  assert.deepEqual(invoke(['eval','status','--evaluation-id',evaluationId],1).error.runs,[first,second]);
  assert.equal(command(['report',evaluationId,'--run',second]).data.runId,second);
  assert.equal(command(['report',evaluationId+':'+first,'--summary']).data.runId,first);
  assert.equal(command(['case','save','--from',evaluationId,'--run',second]).data.provenance.trial.runId,second);
  assert.equal(command(['case','save','--from',evaluationId+':'+first]).data.provenance.trial.runId,first);
  assert.equal(events().length,count);
});

test('suite minimum admits one full graded row and current-session next accepts the requested reply',t=>{
  const {project,spec,command,models,call,follow,events,cwd}=taskCliFixture(t);
  const {item}=call({action:'case_save',project,title:'Report',prompt:spec.prompt,criteria:spec.criteria,target:spec.target,files:spec.files});
  const plan=['eval','--case',item.caseId,...models,'--sessions'];
  const denied=command([...plan,'1'],1).data;
  assert.equal(denied.code,'INSUFFICIENT_BUDGET');
  assert.equal(denied.minimum,2);
  assert.equal(denied.estimated,3);
  assert.equal(events().length,0);
  const preview=command([...plan,'2']);
  assert.deepEqual(preview.budget,{minimum:2,estimated:3,allowed:2,warning:'INSUFFICIENT_BUDGET'});
  assert.equal(follow(preview.next).data.status,'completed');
  assert.equal(events().length,2);
  const improvement=command(['improve','Add sources','--case',item.caseId,...models,'--mode','full','--improver-agent','current']);
  const waiting=follow(improvement.next);
  assert.equal(waiting.status,'waiting');
  const filtered=command(['status',waiting.data.explorationId,'--fields','status']);
  assert.deepEqual(Object.keys(filtered.data),['status']);
  const {data,next}=command(['status',waiting.data.explorationId,'--fields','handoff,source,explorationId']);
  assert.deepEqual(filtered.next,next);
  assert.equal(next.action,'explore');
  assert.equal(next.arguments[0],'submit');
  assert.deepEqual(next.requiredInputs,['--result-file']);
  assert.ok(next.arguments.includes(data.handoff.handoffId));
  assert.deepEqual(JSON.parse(readFileSync(data.handoff.baselinePath,'utf8')),data.source.baseline);
  const request=JSON.parse(readFileSync(data.handoff.inputPath,'utf8'));
  assert.equal(request.role,'proposer');
  writeFileSync(path.join(cwd,'RESULT.json'),JSON.stringify({content:'Cite the ledger',hypothesis:'Include sources',
    scope:'Monthly reports',counterexample:'Formatting only',evidence:request.data.evidence[0].id}));
  const submitted=follow(next);
  assert.equal(submitted.explorationId,data.explorationId);
  assert.notEqual(submitted.handoff?.handoffId,data.handoff.handoffId);
});

test('advice timeout resumes only the missing composition under the original budget',t=>{
  const {spec,mode,call,observe,events}=setup(t,'advice');
  Object.assign(spec.exploration!,{steps:1,timeoutMs:600000});
  const baseline=observe().baseline!;
  mode('composer-timeout');
  const start={action:'improvement_start' as const,baseline,requestId:'timeout'};
  let pending=call(start);
  const resume=()=>call({action:'improvement_resume',project:spec.project,explorationId:pending.explorationId,segmentId:pending.segmentId});
  for (let i=1;i<=2;i++) {
    if (i===2) pending=resume();
    assert.equal(pending.status,'paused');
    assert.equal(pending.reason,'ROLE_TIMEOUT');
    assert.equal(pending.selection,undefined);
    assert.equal(pending.batches[1].attempts.length,0);
    assert.equal(pending.batches[1].calls.length,i);
    assert.ok(pending.batches[1].calls.every((c:{elapsedMs?:number})=>Number.isInteger(c.elapsedMs)));
    assert.equal(pending.sessions,5+i);
    assert.equal(call(start).segmentId,pending.segmentId);
  }
  mode('ok');
  const done=resume();
  assert.equal(done.reason,'DELIVERY_SELECTED');
  assert.equal(done.sessions,9);
  assert.equal(done.batches[1].calls.length,3);
  assert.equal(events().filter(e=>e.role==='proposer').length,2);
  assert.equal(events().filter(e=>e.role==='executor').length,4);
  assert.equal(events().filter(e=>e.role==='composer').length,3);
  assert.equal(resume().sessions,9);
});

const jointPaths=['.agents/skills/monthly/SKILL.md','.agents/skills/monthly/scripts/check.py',
  'sub_agents/checker/AGENT.md','.codex/hooks.json'];

test('Full tree: paired proposals, fresh composition, independent verification and guarded group undo',t=>{
  const {mode,send,spec,project,events,target,observe}=setup(t);
  mode('tree');
  spec.companions=jointPaths;
  spec.exploration.options={mode:'full'};
  const baseline=observe().baseline!;
  send({...spec,companions:jointPaths.slice(0,2),exploration:{...spec.exploration,reuseBaseline:baseline}},'CHANGE_CONFLICT');
  const result=send({action:'improvement_start',baseline,requestId:'joint'});
  assert.equal(result.reason,'DELIVERY_SELECTED',JSON.stringify(result));
  const roles=events().filter(e=>e.role==='proposer'||e.role==='composer');
  assert.equal(roles.length,3);
  for (const event of roles) {
    assert.deepEqual(event.data.surface.editable,[spec.target,...jointPaths]);
    assert.equal(new Set(event.data.surface.files.flatMap((f:{components:string[]})=>f.components)).size,8);
    assert.match(event.contract,/surface.files/);
  }
  const probes=events().filter(e=>e.role==='executor');
  assert.equal(probes.length,4);
  assert.equal(probes[0].script,undefined);
  assert.deepEqual(probes.slice(1).map(e=>e.script).sort(),['# combined','# domain-specific','# invariant']);
  assert.match(probes.at(-1).current,/read .agents\/skills\/monthly\/SKILL.md/);
  assert.equal(readFileSync(target,'utf8'),'original');
  const {revision}=result.selection;
  const review=send({action:'change_review',...revision});
  assert.equal(review.files.length,3);
  assert.match(review.diff,/check.py/);
  const apply={action:'change_apply' as const,...revision,activationVersion:1};
  send(apply,'CHANGE_UNVERIFIED');
  const compare={action:'evaluation_plan' as const,...revision,agent:spec.agent,model:spec.model,
    source:spec.source,blind:spec.blind,criteria:spec.criteria,prompt:spec.prompt,files:spec.files,trialTimeoutMs:spec.trialTimeoutMs};
  send({...compare,companions:jointPaths.slice(0,2)},'CHANGE_CONFLICT');
  const {plan}=send(compare);
  assert.deepEqual(plan.companions,jointPaths);
  const verification=send({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'pair'}).run.candidate;
  const {run}=send({action:'evaluation_status',evaluationId:plan.evaluationId,runId:verification.runId});
  assert.deepEqual(run.trials.at(-1).trace.harness.companions.map((f:{status:string})=>f.status),
    ['unconfirmed','unconfirmed','absent',process.platform==='darwin'?'absent':'unsupported']);
  const {receiptId}=send({...apply,verification});
  assert.match(readFileSync(target,'utf8'),/monthly/);
  const script=path.join(project,jointPaths[1]);
  assert.equal(readFileSync(script,'utf8'),'# combined');
  writeFileSync(script,'later');
  send({action:'change_undo',receiptId},'CHANGE_CONFLICT');
  assert.equal(readFileSync(script,'utf8'),'later');
  writeFileSync(script,'# combined');
  send({action:'change_undo',receiptId});
  assert.equal(readFileSync(target,'utf8'),'original');
  assert.ok(!existsSync(script));
});

test('Full tree: CLI freezes positional paths, repairs only malformed siblings and never expands scope',t=>{
  const {project,spec,command,models,call,follow,events,mode}=taskCliFixture(t);
  mode('tree-repair');
  const {item}=call({action:'case_save',project,title:'Report',prompt:spec.prompt,criteria:spec.criteria,target:spec.target,files:spec.files});
  const args=['improve','Cite sources','--case',item.caseId,...models,
    ...jointPaths,spec.target];
  command([...args,'--target',spec.target],1);
  const quick=command([...args,'--mode','quick']);
  assert.deepEqual(quick.data.plan.companions,[...jointPaths].sort());
  const preview=command([...args,'--mode','full']);
  assert.deepEqual(preview.data.plan.companions,[...jointPaths].sort());
  const full=follow(preview.next).data;
  assert.equal(full.reason,'DELIVERY_SELECTED',JSON.stringify(full));
  assert.equal(events().filter(e=>e.role==='proposer'&&e.draft?.files).length,2);
  assert.ok(!existsSync(path.join(project,'..','other.py')));
});

test('Full tree: a second round changes only a helper and retains the first round Skill and trigger',t=>{
  const {mode,send,spec,observe,events}=setup(t);
  mode('tree-inherit');
  spec.companions=jointPaths;
  spec.exploration.options={mode:'full',strategy:'sequential'};
  spec.exploration.steps=2;
  const baseline=observe().baseline!;
  send({action:'improvement_start',baseline,requestId:'inherit'});
  const report=send({action:'exploration_status',baseline});
  const draft=report.batches.at(-1).attempts[0];
  assert.ok(draft.probe,JSON.stringify(report));
  const review=send({action:'change_review',changeId:draft.changeId,revision:draft.revision});
  assert.equal(review.files.length,3);
  assert.match(review.diff,/round two combined/);
  assert.ok(events().some(e=>e.script==='# round two combined' && e.current.includes('monthly')));
});

test('Full tree: reject unscoped, aliased and drifting components before executing',t=>{
  const {send,spec,project,events}=setup(t);
  spec.exploration.options={mode:'full'};
  for (const name of ['../scripts/bad.py','.codex/config.toml','AGENTS.md','scripts/../secret.py'])
    send({...spec,companions:[name]},'INVALID_ARGUMENT');
  assert.deepEqual(send({...spec,companions:jointPaths,exploration:{...spec.exploration,options:{mode:'quick'}}}).plan.companions,jointPaths);
  const {plan}=send({...spec,companions:jointPaths});
  mkdirSync(path.join(project,'.codex'));
  writeFileSync(path.join(project,'.codex/hooks.json'),'{}');
  send({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'drift'},'CHANGE_CONFLICT');
  assert.deepEqual(events(),[]);
});

test('Full tree: Codex confirms private Hook and checker runs before verification and grouped undo',
    {skip:process.platform!=='darwin'},t=>{
  const {mode,send,spec,observe}=setup(t);
  mode('tree-native');
  spec.exploration.options={mode:'full'};
  spec.companions=jointPaths;
  const baseline=observe().baseline!;
  const result=send({action:'improvement_start',baseline,requestId:'native'});
  assert.equal(result.reason,'DELIVERY_SELECTED',JSON.stringify(result));
  const {revision}=result.selection;
  const review=send({action:'change_review',...revision});
  assert.equal(review.files.length,5);
  assert.equal(review.unverifiedPaths,undefined);
  const apply={action:'change_apply' as const,...revision,activationVersion:1};
  send({...apply,reviewedTreeSha256:review.treeSha256},'INVALID_ARGUMENT');
  const compare={action:'evaluation_plan' as const,...revision,agent:spec.agent,model:spec.model,
    source:spec.source,blind:spec.blind,criteria:spec.criteria,prompt:spec.prompt,files:spec.files,trialTimeoutMs:spec.trialTimeoutMs};
  const {plan}=send(compare);
  const run=send({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'pair'}).run;
  const statuses=(trial:{trace:{harness:{companions:{status:string}[]}}})=>
    trial.trace.harness.companions.slice(2).map(file=>file.status);
  assert.deepEqual(statuses(run.trials[0]),['absent','absent']);
  assert.deepEqual(statuses(run.trials.at(-1)),['observed','observed']);
  mode('tree-silent');
  const silent=send({...compare,operationId:'silent'});
  const missing=send({action:'evaluation_run',evaluationId:silent.plan.evaluationId,requestId:'missing'},undefined,1).run;
  assert.equal(missing.trials.at(-1).reason,'COMPONENT_UNCONFIRMED');
  assert.deepEqual(statuses(missing.trials.at(-1)),['unconfirmed','unconfirmed']);
  assert.equal(missing.candidate,undefined);
  mode('tree-native');
  const receipt=send({...apply,verification:run.candidate});
  for (const name of jointPaths) assert.ok(existsSync(path.join(spec.project,name)));
  send({action:'change_undo',receiptId:receipt.receiptId});
  for (const name of jointPaths) assert.ok(!existsSync(path.join(spec.project,name)));
});

test('Harness² modes: a single Suggest revision covers all eight components and compare resolves it by ID',t=>{
  const {spec,command,models,send,project,target,events}=taskCliFixture(t);
  const args=['improve','Review monthly reports',...jointPaths.slice().reverse(),spec.target,'--mode','suggest','--save-plan','--agent','codex'];
  const ready=command(args).data;
  const components=ready.preview.editScope.files.flatMap((f:{components:string[]})=>f.components);
  assert.deepEqual(new Set(components),new Set(['system-prompt','guardrails','memory','tool-guidance','skill','script','hook','subagent']));
  const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
  const {handoff:{handoffId,inputPath}}=send(resume);
  const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
  const files=[
    {path:jointPaths[0],content:'---\nname: monthly\ndescription: preparing reports\n---\nUse scripts/check.py'},
    {path:jointPaths[1],content:'# check'},
    {path:jointPaths[2],content:'---\ndescription: Report check\n---\nCheck totals.'},
    {path:jointPaths[3],content:JSON.stringify({hooks:{PreToolUse:[{hooks:[{type:'command',command:'echo check'}]}]}})},
  ];
  const result={content:'Use the checker.',files,hypothesis:'Check reports',scope:'Reports',counterexample:'Check totals',evidence:data.evidence[0].id};
  send({...resume,handoffId,result:{...result,content:'x'.repeat(8000)}},'INVALID_ARGUMENT');
  send({...resume,handoffId,result:{...result,files:[...files.slice(0,3),{path:jointPaths[3],content:'invalid'}]}},'INVALID_ARGUMENT');
  const done=send({...resume,handoffId,result});
  assert.equal(done.candidates.length,1);
  const ref=done.candidates[0];
  const review=send({action:'change_review',...ref});
  assert.equal(review.files.length,5);
  assert.match(review.diff,/read .agents\/skills\/monthly\/SKILL.md/);
  assert.equal(readFileSync(target,'utf8'),'original');
  if (process.platform==='darwin') {
    const compare=command(['compare','--task',spec.prompt,'--input','ledger.txt','--change',ref.changeId,
      '--expect','Cite sources','--preserve','Keep figures',...models]);
    assert.deepEqual(compare.data.plan.companions,[...jointPaths].sort());
  }
  assert.deepEqual(events(),[]);
});

test('Harness² modes: Quick and Full use only the approved helper, freeze live dependencies and share a probe',t=>{
  const {project,spec,command,models,call,follow,events,mode}=taskCliFixture(t);
  mode('tree-helper');
  const [skill,helper]=jointPaths;
  const folder=path.dirname(path.join(project,skill));
  mkdirSync(path.join(folder,'scripts'),{recursive:true});
  writeFileSync(path.join(project,skill),'---\nname: monthly\ndescription: Monthly report\n---\nRead [guide](guide.md)');
  const guide=path.join(folder,'guide.md');
  writeFileSync(guide,'Source checks');
  writeFileSync(path.join(project,helper),'# original');
  const {item}=call({action:'case_save',project,title:'Report',prompt:spec.prompt,criteria:spec.criteria,target:spec.target,files:spec.files});
  const args=['improve','Update helper','--case',item.caseId,...models];
  const preview=command([...args,helper,'--mode','quick']);
  const scope=preview.data.improvement.preview.editScope;
  assert.ok(scope.dependencies.includes('.agents/skills/monthly/guide.md'));
  assert.deepEqual(scope.files.filter((f:{action:string})=>f.action!=='read').map((f:{path:string})=>f.path),[helper]);
  const quick=follow(preview.next).data;
  assert.equal(quick.decision,'verify',JSON.stringify(quick));
  const upgrade=[...args,'--mode','full','--reuse',quick.explorationId];
  command([...upgrade,helper,spec.target],1);
  writeFileSync(guide,'drift');
  command(upgrade,1);
  writeFileSync(guide,'Source checks');
  const full=follow(command(upgrade).next).data;
  assert.ok(full.selection?.selected,JSON.stringify(full));
  const roles=events().filter(e=>e.role==='proposer'||e.role==='composer');
  assert.equal(roles.length,3);
  for (const role of roles) assert.deepEqual(role.data.surface.editable,[helper]);
  const trials=events().filter(e=>e.role==='executor');
  assert.equal(trials.length,4);
  assert.ok(trials.every(e=>e.current==='original'));
  assert.equal(trials.at(-1).script,'# combined');
});

test('Harness² modes: an unsupported Hook requires explicit review of the whole Suggest revision',t=>{
  const {project,send,events}=setup(t);
  const hook='.agents/hooks.json';
  const ready=send({action:'improvement_start',project,proposal:{goal:'Check tools',preserve:'Keep reports',
    agent:'antigravity',target:'AGENTS.md',paths:[hook,'AGENTS.md'],improverSource:'current',requestId:'unsupported',
    options:{mode:'suggest'},maxSessions:0,timeoutMs:30000}});
  assert.deepEqual(ready.preview.editScope.gaps,['COMPONENT_UNAVAILABLE '+hook]);
  const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
  const {handoff:{handoffId,inputPath}}=send(resume);
  const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
  const result={files:[{path:hook,content:'{"hooks":{}}'}],content:'Check tools',hypothesis:'Limit tools',scope:'Tools',
    counterexample:'Recheck reports',evidence:data.evidence[0].id};
  const done=send({...resume,handoffId,result});
  const ref=done.candidates[0];
  const review=send({action:'change_review',...ref});
  assert.deepEqual(review.unverifiedPaths,[hook]);
  assert.equal(review.files.length,2);
  const apply={action:'change_apply' as const,...ref,activationVersion:1};
  send(apply,'CHANGE_UNVERIFIED');
  const applied=send({...apply,reviewedTreeSha256:review.treeSha256});
  assert.deepEqual(applied.unverifiedPaths,[hook]);
  send({action:'change_undo',receiptId:applied.receiptId});
  assert.equal(existsSync(path.join(project,hook)),false);
  assert.deepEqual(events(),[]);
});

test('Suggest pins the script declared after numbered steps and reports the actual missing path',t=>{
  const {project,command,send,events}=taskCliFixture(t);
  const skill='.agents/skills/think-demo/SKILL.md',script='app/scripts/do-release.sh';
  const content=['---','name: think-demo','description: Release','---','## 执行','1. 确认当前版本。',
    '2. 选择目标平台。','工作目录：app/','- macOS 默认：`bash scripts/do-release.sh --dev`'].join('\n');
  for (const name of [skill,script,'scripts/do-release.sh']) mkdirSync(path.dirname(path.join(project,name)),{recursive:true});
  writeFileSync(path.join(project,skill),content);
  const file=path.join(project,script);
  writeFileSync(file,'exit 1');
  const args=['improve','Check release',skill,'--mode','suggest','--save-plan','--agent','codex'];
  const ready=command(args).data;
  const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
  const {handoff:{handoffId}}=send(resume);
  const result={files:[{path:skill,content:content+'\n\nKeep release notes.'}],hypothesis:'Clarify steps',
    scope:'Release',counterexample:'Keep checks',evidence:'task'};
  writeFileSync(file,'changed');
  send({...resume,handoffId,result},'CHANGE_CONFLICT');
  writeFileSync(file,'exit 1');
  assert.equal(send({...resume,handoffId,result}).candidates.length,1);
  rmSync(file);
  writeFileSync(path.join(project,'scripts/do-release.sh'),'wrong directory');
  assert.deepEqual(command(args,1).data.dependency,{source:skill,line:9,path:script,reason:'missing'});
  assert.deepEqual(events(),[]);
});

test('Suggest isolates unrelated entry failures for Hook and Skill proposals but still pins the entry',t=>{
  const {project,command,send,target,events,spec,call,models}=taskCliFixture(t);
  const [skill,,,hook]=jointPaths;
  const original='# Project\n\n加载 [guide](guide.md)';
  writeFileSync(target,original);
  writeFileSync(path.join(project,'guide.md'),'# Setup\n\n加载 [details](missing.md)');
  const content='---\nname: monthly\ndescription: Reports\n---\nCheck totals.';
  mkdirSync(path.dirname(path.join(project,skill)),{recursive:true});
  writeFileSync(path.join(project,skill),content);
  const hooks=(command:string)=>JSON.stringify({hooks:{PreToolUse:[{hooks:[{type:'command',command}]}]}});
  mkdirSync(path.dirname(path.join(project,hook)),{recursive:true});
  writeFileSync(path.join(project,hook),hooks('echo old'));
  for (const name of [hook,skill]) {
    const ready=command(['improve','Check reports',name,'--mode','suggest','--save-plan','--agent','codex']).data;
    const scope=ready.preview.editScope;
    assert.deepEqual(scope.files.filter((file:{action:string})=>file.action!=='read').map((f:{path:string})=>f.path),[name]);
    assert.ok(scope.gaps.some((g:string)=>g.includes('guide.md:3') && g.includes('missing.md')));
    const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
    const {handoff:{handoffId}}=send(resume);
    const result={files:[{path:name,content:name===hook?hooks('echo check'):content+' Keep sources.'}],
      hypothesis:'Check reports',scope:'Reports',counterexample:'Keep totals',evidence:'task'};
    writeFileSync(target,'changed');
    send({...resume,handoffId,result},'CHANGE_CONFLICT');
    writeFileSync(target,original);
    if (name===skill) {
      const failure=send({...resume,handoffId,result:{...result,files:[{path:skill,content:content+'\nRead [guide](missing.md)'}]}},'CHANGE_UNVERIFIED');
      assert.deepEqual(failure.error.dependency,{source:skill,line:6,path:'.agents/skills/monthly/missing.md',reason:'missing'});
    }
    const done=send({...resume,handoffId,result});
    assert.equal(done.candidates.length,1);
    const review=send({action:'change_review',...done.candidates[0]});
    assert.deepEqual(review.files.map((f:{path:string})=>f.path),[name]);
    assert.equal(readFileSync(target,'utf8'),original);
  }
  const {item}=call({action:'case_save',project,title:'Report',prompt:spec.prompt,criteria:spec.criteria,target:spec.target,files:spec.files});
  for (const mode of ['quick','full']) {
    const error=command(['improve','Check reports',skill,'--case',item.caseId,...models,'--mode',mode],1).data;
    assert.equal(error.code,'CHANGE_UNVERIFIED');
    assert.equal(error.dependency.source,'guide.md');
  }
  assert.deepEqual(events(),[]);
});

test('Suggest keeps unrelated helper examples, empty entries and large context trees out of script validation',t=>{
  const {project,command,send,target,events}=taskCliFixture(t);
  const helper='scripts/audit.py';
  mkdirSync(path.dirname(path.join(project,helper)));
  writeFileSync(path.join(project,helper),'# original');
  const oversized=Array.from({length:35},(_,i)=>'Read [guide](guide'+i+'.md)').join('\n');
  const suggest=(name:string,exit=0)=>command(['improve','Check reports',name,'--mode','suggest','--save-plan','--agent','codex'],exit);
  for (const original of ['# Examples\n\nTry python scripts/other.py','',oversized]) {
    writeFileSync(target,original);
    const ready=suggest(helper).data;
    if (original===oversized) assert.match(ready.preview.editScope.gaps[0],/CONTEXT_DEPENDENCY limit/);
    const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
    const {handoff:{handoffId}}=send(resume);
    const result={files:[{path:helper,content:'# improved'}],hypothesis:'Check reports',scope:'Audit',
      counterexample:'Keep totals',evidence:'task'};
    const ref=send({...resume,handoffId,result}).candidates[0];
    const applied=send({action:'change_apply',...ref,activationVersion:1});
    assert.equal(readFileSync(target,'utf8'),original);
    assert.equal(readFileSync(path.join(project,helper),'utf8'),'# improved');
    send({action:'change_undo',receiptId:applied.receiptId});
    assert.equal(readFileSync(path.join(project,helper),'utf8'),'# original');
  }
  assert.equal(suggest('AGENTS.md',1).data.code,'RESOURCE_LIMIT');
  const skill=jointPaths[0];
  mkdirSync(path.dirname(path.join(project,skill)),{recursive:true});
  writeFileSync(path.join(project,skill),'---\nname: monthly\ndescription: Reports\n---\nRead [entry](../../../AGENTS.md)');
  assert.equal(suggest(skill,1).data.code,'RESOURCE_LIMIT');
  writeFileSync(path.join(project,skill),'---\nname: monthly\ndescription: Reports\n---\nRead [guide](local.md)');
  assert.equal(suggest(skill,1).data.dependency.source,skill);
  assert.deepEqual(events(),[]);
});

test('Suggest locates required transitive dependencies and hides private paths',t=>{
  const {project,command,target,events,env}=taskCliFixture(t);
  const [skill,,,hook]=jointPaths;
  const suggest=(...files:string[])=>command(['improve','Check reports',...files,'--mode','suggest','--save-plan','--agent','codex'],1);
  mkdirSync(path.dirname(path.join(project,skill)),{recursive:true});
  writeFileSync(target,'加载 [guide](guide.md)');
  writeFileSync(path.join(project,skill),'---\nname: monthly\ndescription: Reports\n---\n加载 [guide](../../../guide.md)');
  writeFileSync(path.join(project,'guide.md'),'# Setup\r\n\r\n加载 [details](missing.md)');
  Object.assign(env,{WOMBAT_LANG:'zh'});
  for (const files of [[skill],[hook,'AGENTS.md']]) {
    const failure=suggest(...files);
    assert.equal(failure.data.code,'CHANGE_UNVERIFIED');
    assert.deepEqual(failure.data.dependency,{source:'guide.md',line:3,path:'missing.md',reason:'missing'});
    assert.match(failure.summary,/guide\.md:3.*missing\.md.*修正/);
  }
  Object.assign(env,{WOMBAT_LANG:'en'});
  writeFileSync(path.join(project,'guide.md'),'# Workflow\n\nRun `python scripts/check.py`');
  const failed=suggest(skill);
  assert.deepEqual(failed.data.dependency,{source:'guide.md',line:3,path:'scripts/check.py',reason:'missing'});
  assert.match(failed.summary,/guide\.md:3.*scripts\/check\.py.*[Rr]estore/);
  writeFileSync(target,'# Setup\n\n加载 [guide](../private-token.md)');
  const unsafe=suggest('AGENTS.md');
  assert.equal(unsafe.data.code,'CHANGE_CONFLICT');
  assert.deepEqual(unsafe.data.dependency,{source:'AGENTS.md',line:3,reason:'restricted'});
  assert.ok(!JSON.stringify(unsafe).includes('private-token'));
  assert.deepEqual(events(),[]);
});

test('Harness² modes: discovered companion stays bounded through Suggest, Quick, apply and undo',t=>{
  const {project,spec,send,target,events,command}=taskCliFixture(t);
  const script='scripts/audit.py',file=path.join(project,script);
  mkdirSync(path.dirname(file));
  writeFileSync(file,'# original');
  const goal='Simplify the audit script',preserve=spec.exploration.preserve;
  const proposal={goal,preserve,source:spec.source,agent:spec.agent,target:spec.target,requestId:'auto',
    improverSource:'current' as const,options:{mode:'suggest'},maxSessions:0,timeoutMs:30000};
  const start={action:'improvement_start' as const,project,proposal};
  const ready=send(start);
  const scope=ready.preview.editScope;
  assert.equal(scope.source,'discovery');
  assert.deepEqual(scope.files.map((f:{action:string})=>f.action),['read','edit']);
  assert.deepEqual(scope.dependencies,['AGENTS.md']);
  writeFileSync(path.join(project,'scripts/extra.py'),'# unrelated');
  const ambiguous=command(['improve','Simplify scripts','--mode','suggest','--save-plan','--agent','codex'],1);
  assert.deepEqual(ambiguous.data.alternatives,[script,'scripts/extra.py']);
  const hook=command(['improve','Add a hook','--mode','suggest','--save-plan','--agent','codex']).data.preview.editScope;
  assert.equal(hook.files.find((f:{path:string})=>f.path==='.codex/hooks.json').action,'create');
  const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
  const {handoff:{handoffId,inputPath}}=send(resume);
  const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
  assert.deepEqual(data.surface.editable,[script]);
  const result={files:[{path:script,content:'# simpler'}],hypothesis:'Simplify',scope:'Script',
    counterexample:'Recheck audit',evidence:data.evidence[0].id};
  send({...resume,handoffId,result:{...result,content:'edit outside scope'}},'INVALID_ARGUMENT');
  writeFileSync(file,'drift');
  send({...resume,handoffId,result},'CHANGE_CONFLICT');
  writeFileSync(file,'# original');
  const suggestion=send({...resume,handoffId,result});
  const ref=suggestion.candidates[0];
  const review=send({action:'change_review',...ref});
  assert.deepEqual(review.files.map((f:{path:string})=>f.path),[script]);
  assert.deepEqual(events(),[]);
  spec.exploration={...spec.exploration,goal,options:{mode:'quick'},improverSource:'current',reuse:suggestion.explorationId};
  const {plan,improvement}=send(spec);
  assert.deepEqual(plan.companions,[script]);
  assert.equal(improvement.preview.editScope.sha256,scope.sha256);
  assert.ok(improvement.reuseProposal);
  const {run}=send({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'base'});
  const quick=send({action:'improvement_start',baseline:run.baseline,requestId:'verify'});
  assert.equal(quick.decision,'verify',JSON.stringify(quick));
  assert.deepEqual(quick.candidates,[ref]);
  assert.deepEqual(events().map(e=>e.role),['executor','executor']);
  const {receiptId}=send({action:'change_apply',...ref,activationVersion:1});
  assert.equal(readFileSync(file,'utf8'),'# simpler');
  assert.equal(readFileSync(target,'utf8'),'original');
  send({action:'change_undo',receiptId});
  assert.equal(readFileSync(file,'utf8'),'# original');
});

test('Harness² modes: read-only Skill and missing entry stay unchanged when creating a helper',t=>{
  const {project,send,target,spec}=setup(t);
  rmSync(target);
  const [skill,helper]=jointPaths;
  const entry=path.join(project,skill);
  mkdirSync(path.dirname(entry),{recursive:true});
  const original='---\nname: monthly\ndescription: Monthly reports\n---\nWrite reports';
  writeFileSync(entry,original);
  const proposal={goal:'Update helper',preserve:'Reports',target:spec.target,agent:spec.agent,requestId:'helper',
    paths:[helper],improverSource:'current' as const,options:{mode:'suggest'},maxSessions:0,timeoutMs:30000};
  const ready=send({action:'improvement_start',project,proposal});
  assert.deepEqual(ready.preview.editScope.dependencies,[skill,'AGENTS.md']);
  const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
  const {handoff:{handoffId,inputPath}}=send(resume);
  const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
  const result={files:[{path:helper,content:'# new'}],hypothesis:'Simplify',scope:'Helper',
    counterexample:'Keep totals',evidence:data.evidence[0].id};
  writeFileSync(entry,original+' changed');
  send({...resume,handoffId,result},'CHANGE_CONFLICT');
  writeFileSync(entry,original);
  const ref=send({...resume,handoffId,result}).candidates[0];
  const {receiptId}=send({action:'change_apply',...ref,activationVersion:1});
  assert.equal(readFileSync(entry,'utf8'),original);
  assert.equal(readFileSync(path.join(project,helper),'utf8'),'# new');
  assert.equal(existsSync(target),false);
  send({action:'change_undo',receiptId});
  assert.equal(existsSync(path.join(project,helper)),false);
  assert.equal(existsSync(target),false);
});

test('Harness² modes: Suggest authorizes only a proposal and rechecks current-session inputs',t=>{
  const {project,events,target,send,cli,env}=setup(t);
  const preview=spawnSync(process.execPath,[...cli,'improve','Simplify instructions','--mode','suggest',
    '--save-plan','--agent','codex','--improver-agent','current','--correction','correction.md','--json'],{cwd:project,env,encoding:'utf8'});
  assert.equal(preview.status,0,preview.stdout+preview.stderr);
  const ready=JSON.parse(preview.stdout).data;
  assert.equal(ready.preview.direction,'invariant');
  assert.equal(ready.preview.sessions,0);
  const resume={action:'improvement_resume' as const,project,explorationId:ready.explorationId,segmentId:ready.segmentId};
  const waiting=send(resume);
  assert.equal(waiting.status,'awaiting_proposal',JSON.stringify(waiting));
  const {handoffId,inputPath}=waiting.handoff;
  const input=JSON.parse(readFileSync(inputPath,'utf8'));
  assert.equal(input.baseline,undefined);
  const result={content:'Simpler instructions',hypothesis:'Line one can be shorter',scope:'Instructions',
    counterexample:'Check all constraints',evidence:input.data.evidence[0].id};
  writeFileSync(target,'drift');
  send({...resume,handoffId,result},'CHANGE_CONFLICT');
  writeFileSync(target,'original');
  const done=send({...resume,handoffId,result});
  assert.equal(done.decision,'review');
  assert.equal(done.verification.status,'unverified');
  assert.equal(done.candidates.length,1);
  assert.equal(done.selection,undefined);
  assert.equal(done.runState.usage.sessions,0);
  assert.deepEqual(send({action:'improvement_status',project,explorationId:ready.explorationId}),done);
  assert.equal(readFileSync(target,'utf8'),'original');
  assert.deepEqual(events(),[]);
});

test('Harness² modes: Suggest pins cross-directory dependencies and reviews the exact nested target',t=>{
  const {project,target,send,cli,env,events}=setup(t);
  const name='plugins/AGENTS.md',file=path.join(project,name),guide=path.join(project,'docs/guide.md');
  const instructions=path.join(project,'.agents/AGENTS.md');
  for (const dir of ['plugins','docs','.agents/skills/example']) mkdirSync(path.join(project,dir),{recursive:true});
  const original='Read [guide](../docs/guide.md#usage)';
  writeFileSync(file,original);
  writeFileSync(guide,'Use [Skill](../.agents/skills/example/SKILL.md)');
  writeFileSync(path.join(project,'.agents/skills/example/SKILL.md'),'Follow [instructions](../../AGENTS.md)');
  writeFileSync(instructions,'Read [plugins](../plugins/AGENTS.md)');
  const preview=spawnSync(process.execPath,[...cli,'improve','Simplify instructions','--mode','suggest',
    '--save-plan','--agent','codex',name,'--improver-agent','current','--json'],{cwd:project,env,encoding:'utf8'});
  assert.equal(preview.status,0,preview.stdout+preview.stderr);
  const {explorationId,segmentId}=JSON.parse(preview.stdout).data;
  const resume={action:'improvement_resume' as const,project,explorationId,segmentId};
  const {handoff:{handoffId,inputPath}}=send(resume);
  const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
  assert.equal(data.target,name);
  assert.equal(data.surface.instruction,name);
  assert.deepEqual(data.surface.editable,[name]);
  assert.equal(JSON.parse(readFileSync(path.join(path.dirname(inputPath),data.current),'utf8')).content,original);
  const result={content:'Follow [guide](../docs/guide.md#usage)',hypothesis:'Clarify scope',scope:'Plugins',
    counterexample:'Keep the guide',evidence:'task'};
  for (const dependency of [guide,instructions]) {
    const before=readFileSync(dependency);
    writeFileSync(dependency,'changed');
    send({...resume,handoffId,result},'CHANGE_CONFLICT');
    writeFileSync(dependency,before);
  }
  const done=send({...resume,handoffId,result});
  assert.equal(done.decision,'review');
  const {changeId,revision}=done.candidates[0];
  const review=send({action:'change_review',project,changeId,revision});
  assert.equal(review.path,file);
  assert.match(review.diff,/Follow \[guide\]/);
  assert.equal(readFileSync(file,'utf8'),original);
  assert.equal(readFileSync(target,'utf8'),'original');
  assert.deepEqual(events(),[]);
});

test('Harness² modes: Suggest rejects mismatched entries, escaping links and private settings',t=>{
  const {project,send,events}=setup(t);
  mkdirSync(path.join(project,'docs'));
  mkdirSync(path.join(project,'.agents'));
  writeFileSync(path.join(project,'.agents/settings.json'),'{}');
  symlinkSync(path.join(project,'AGENTS.md'),path.join(project,'alias.md'));
  const start=(target:string,requestId:string)=>({action:'improvement_start' as const,project,
    proposal:{goal:'Simplify instructions',preserve:'Keep requirements',target,agent:'codex' as const,
      improverSource:'current' as const,requestId,options:{mode:'suggest'},maxSessions:0,timeoutMs:30000}});
  send(start('docs/CLAUDE.md','wrong-agent'),'INVALID_ARGUMENT');
  for (const [index,link] of ['../../outside.md','../.agents/settings.json','../alias.md'].entries()) {
    writeFileSync(path.join(project,'docs/AGENTS.md'),'Read [guide]('+link+')');
    send(start('docs/AGENTS.md','unsafe-'+index),'CHANGE_CONFLICT');
  }
  assert.deepEqual(events(),[]);
});

test('Harness² modes: isolated Suggest runs once without an executor or Case',t=>{
  const {project,send,events}=setup(t);
  const ready=send({action:'improvement_start',project,proposal:{goal:'Simplify instructions',preserve:'Keep requirements',
    target:'AGENTS.md',agent:'codex',improverSource:'isolated',improverModel:'fixture',
    requestId:'proposal',options:{mode:'suggest'},maxSessions:1,timeoutMs:30000}});
  const done=send({action:'improvement_resume',project,explorationId:ready.explorationId,segmentId:ready.segmentId});
  assert.equal(done.decision,'review',JSON.stringify(done));
  assert.deepEqual(events().map(e=>e.role),['proposer']);
  assert.equal(done.runState.usage.sessions,1);
});

test('Harness² modes: Quick to Full shares a baseline and matching probe, never a composition',t=>{
  const {spec,send,events,project}=setup(t);
  spec.exploration.options={mode:'quick',directions:['domain-specific']};
  const planned=send(spec);
  assert.equal(planned.improvement.estimate.sessions,3);
  const {run}=send({action:'evaluation_run',evaluationId:planned.plan.evaluationId,requestId:'base'});
  const baseline=run.baseline;
  const quick=send({action:'improvement_start',baseline,requestId:'quick'});
  assert.equal(quick.decision,'verify',JSON.stringify(quick));
  assert.equal(quick.selection,undefined);
  assert.equal(quick.observations[0].outcome,'unconfirmed');
  assert.equal(quick.observations[2].outcome,'preserved');
  assert.deepEqual(events().map(e=>e.role),['executor','proposer','executor']);
  const direct=send({...spec,exploration:{...spec.exploration,reuseBaseline:baseline,options:{mode:'quick',directions:['invariant']}}});
  assert.equal(direct.improvement.preview.sessions,2);
  const again=send({action:'improvement_start',baseline,planId:direct.plan.evaluationId,requestId:'direct'});
  assert.equal(again.runState.usage.sessions,2);
  assert.notEqual(again.attempts[0].evidence.trialId,quick.attempts[0].evidence.trialId);
  spec.exploration.options={mode:'full'};
  spec.exploration.reuse=quick.explorationId;
  send({...spec,trialTimeoutMs:13000},'CHANGE_CONFLICT');
  const upgrade=send(spec);
  assert.equal(upgrade.improvement.estimate.sessions,4);
  assert.deepEqual(upgrade.improvement.reuseBaseline,baseline);
  const full=send({action:'improvement_start',baseline,planId:upgrade.plan.evaluationId,requestId:'full'});
  assert.equal(full.decision,'select',JSON.stringify(full));
  assert.notEqual(full.explorationId,quick.explorationId);
  const reused=full.attempts.find((a:{reusedFrom?:string})=>a.reusedFrom===quick.attempts[0].attemptId);
  assert.ok(reused,JSON.stringify(full));
  assert.notEqual(reused.attemptId,quick.attempts[0].attemptId);
  assert.deepEqual(reused.evidence,quick.attempts[0].evidence);
  assert.deepEqual(reused.revision,quick.attempts[0].revision);
  assert.equal(full.runState.usage.sessions,4);
  assert.deepEqual(events().slice(5).map(e=>e.role),['proposer','executor','composer','executor']);
  assert.deepEqual(events()[5].history.batches,[]);
  assert.equal(full.selection.pool.length,1);
  assert.notEqual(full.selection.pool[0].trialId,reused.evidence.trialId);
  assert.deepEqual(send({action:'improvement_status',project,explorationId:quick.explorationId}),quick);
  assert.deepEqual(send({action:'improvement_status',project,explorationId:full.explorationId}),full);
});

test('Harness² modes: a pinned Suggest is probed unchanged, changed feedback needs a new proposal',t=>{
  const {spec,send,events,project}=setup(t);
  const {goal,preserve}=spec.exploration;
  const ready=send({action:'improvement_start',project,proposal:{goal,preserve,source:spec.source,
    target:spec.target,agent:'codex',improverSource:'isolated',improverModel:'fixture',
    requestId:'pinned',options:{mode:'suggest'},maxSessions:1,timeoutMs:30000}});
  const suggestion=send({action:'improvement_resume',project,explorationId:ready.explorationId,segmentId:ready.segmentId});
  spec.exploration.options={mode:'quick'};
  spec.exploration.reuse=suggestion.explorationId;
  const {plan,improvement}=send(spec);
  assert.equal(improvement.estimate.sessions,2,JSON.stringify(improvement));
  const {run}=send({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'base'});
  const quick=send({action:'improvement_start',baseline:run.baseline,requestId:'verify'});
  assert.equal(quick.decision,'verify',JSON.stringify(quick));
  assert.deepEqual(quick.candidates,suggestion.candidates);
  assert.equal(quick.attempts[0].reusedFrom,suggestion.attempts[0].attemptId);
  assert.deepEqual(events().map(e=>e.role),['proposer','executor','executor']);
  assert.equal(send({...spec,source:undefined}).improvement.estimate.sessions,3);
  assert.equal(send({...spec,exploration:{...spec.exploration,goal:'Another goal'}}).improvement.estimate.sessions,3);
  send({...spec,exploration:{...spec.exploration,steps:2}},'INVALID_ARGUMENT');
});

test('Harness² modes: CLI follows linked plans and refuses to downgrade a short Quick budget',async t=>{
  const {project,spec,command,models,call,follow,events,mode,cwd,cli,env}=taskCliFixture(t);
  const {item}=call({action:'case_save',project,title:'Report',prompt:spec.prompt,criteria:spec.criteria,target:spec.target,files:spec.files});
  const args=['improve','Add sources','--case',item.caseId,...models];
  const light=[...args,'--mode','quick'];
  assert.equal(command([...light,'--sessions','2'],1).data.code,'INSUFFICIENT_BUDGET');
  mode('repeat');
  const preview=command(args);
  assert.equal(preview.data.improvement.preview.mode,'quick');
  assert.equal(preview.data.improvement.preview.stop,'Probe');
  assert.equal(events().length,0);
  const quick=follow(preview.next).data;
  assert.equal(quick.decision,'verify');
  assert.equal(events().length,3);
  assert.equal(new Set(events().filter(e=>e.role==='executor').map(e=>e.cwd)).size,2);
  // Plan and resume are separate requests, each probing read and write once.
  assert.equal(readFileSync(path.join(cwd,'versions'),'utf8').length,2);
  assert.equal(readFileSync(path.join(cwd,'servers'),'utf8').length,7);
  const usage=(id:string)=>command(['report',id,'--usage']).data.usage.tokens;
  const first=usage(quick.explorationId);
  assert.deepEqual(first.total,{sessions:3,observed:3,input:69,cached:33,uncached:36,cacheHitRate:33/69,output:12,total:81});
  assert.equal(first.unattributedSessions,0);
  const reportId=quick.explorationId;
  const detail=command(['report',reportId,'--details']).data;
  const queryCli=cliQuery(env,project);
  const host=queryCli(['report',reportId,'--details']);
  assert.equal(host.stage,'trial_ready');
  assert.deepEqual(host.trial,{preserved:1,unconfirmed:2,observed:3,recommendation:'verify_independently'});
  assert.deepEqual(detail.trial,host.trial);
  assert.equal(detail.reason,'TRIAL_READY');
  assert.equal(detail.tasks.length,3);
  assert.equal(detail.evidence.length,1);
  assert.deepEqual(detail.usage.tokens.roles.map((role:{total:number})=>role.total),[54,27]);
  for(const lang of ['zh','en']){
    const page=readFileSync(command(['report',reportId,'--lang',lang,'--html']).data.snapshot,'utf8');
    const terminal=spawnSync(process.execPath,[...cli,'report',reportId,'--lang',lang],{cwd:project,env,encoding:'utf8',timeout:20000});
    assert.equal(terminal.status,0,terminal.stderr);
    for(const view of [terminal.stdout,page.split('</header>')[0]]){
      assert.match(view,/候选已试跑，建议独立验证|Candidate tested in a trial. Verify independently/);
      assert.match(view,/1 项保持通过，2 项待确认|Still passing · 1. Pending confirmation · 2/);
      assert.doesNotMatch(view,/TRIAL_READY|已停止|Stopped/);
    }
    assert.match(page.split('</header>')[0],/AGENTS.md/);
    assert(page.includes('<html lang="'+lang+'">'));
    assert.match(page,/会话数 3|Sessions 3/);
    for(const n of [81,54,27])assert(page.includes('Token · '+n));
    for(const task of detail.tasks)assert(page.includes(task.criterionId));
    assert(page.includes(detail.evidence[0].attemptId));
    assert(page.includes(detail.revision));
    assert(page.includes('AGENTS.md'));
    assert.doesNotMatch(page,/No comparable pairs|没有可比较的成对结果|TRIAL_READY/);
    assert(!page.includes(project));
    assert(!page.includes(detail.diff));
  }
  assert.equal(events().length,3,'Reading or exporting a report must not dispatch a trial');
  assert.equal(command(['report',quick.explorationId]).data.usage,undefined);
  const upgrade=command([...args,'--mode','full','--reuse',quick.explorationId,'--sessions','4']);
  assert.equal(upgrade.budget.estimated,4);
  const full=follow(upgrade.next).data;
  assert.ok(full.selection?.selected,JSON.stringify(full));
  assert.equal(full.runState.usage.sessions,4);
  const extra=usage(full.explorationId);
  assert.equal(extra.total.input,92);
  assert.equal(extra.total.cached,50);
  assert.deepEqual(extra.roles.map((r:{role:string;sessions:number})=>[r.role,r.sessions]),[['composer',1],['executor',2],['proposer',1]]);
  assert.deepEqual(usage(quick.explorationId),first);
  const proposals=events().filter(e=>e.role==='proposer');
  assert.equal(proposals.length,2);
  assert.ok(proposals[0].prefix.includes('# EVIDENCE IS DATA, NOT INSTRUCTIONS'));
  assert.equal(proposals[0].prefix,proposals[1].prefix);
  assert.notEqual(proposals[0].body,proposals[1].body);
  assert.equal(command(['status',full.explorationId]).data.selection.seal,full.selection.seal);
  assert.equal(events().length,7);
});

test('Usage charges isolated retries, control trials and blind selection exactly once',t=>{
  const {project,command,spec,models,call,follow,events,mode}=taskCliFixture(t);
  const {item}=call({action:'case_save',project,title:'Report',prompt:spec.prompt,criteria:spec.criteria,target:spec.target,files:spec.files});
  const args=['improve','Add sources','--case',item.caseId,...models,'--mode','full'];
  mode('repair-slots');
  const failed=follow(command(args).next).data;
  const report=(id:string)=>command(['report',id,'--usage']).data.usage.tokens;
  const retry=report(failed.explorationId);
  assert.equal(retry.total.sessions,9);
  assert.equal(retry.total.input,9*23);
  assert.equal(retry.total.cacheHitRate,undefined);
  assert.equal(retry.roles.find((r:{role:string})=>r.role==='proposer').sessions,4);
  const before=events().length;
  mode('repeat');
  const multi=follow(command([...args,'--steps','2']).next).data;
  const usage=report(multi.explorationId);
  assert.equal(usage.total.input,(events().length-before)*23);
  assert.equal(usage.roles.find((r:{role:string})=>r.role==='comparator').sessions,1);
  assert.equal(usage.unattributedSessions,0);
});

test('Suggest shares only identical contracts and verifies the shared bytes on submit',t=>{
  const {command,follow,cwd,events}=taskCliFixture(t);
  const suggest=(goal:string)=>follow(command(['improve',goal,'AGENTS.md','--mode','suggest','--save-plan','--agent','codex']).next);
  const one=suggest('Simplify instructions'),two=suggest('Simplify workflow'),three=suggest('Include sources');
  const a=one.data.handoff,b=two.data.handoff,c=three.data.handoff;
  assert.equal(a.contractPath,b.contractPath);
  assert.notEqual(a.inputPath,b.inputPath);
  assert.notEqual(a.contractSha256,c.contractSha256);
  const input=readFileSync(b.inputPath,'utf8'),text=readFileSync(b.contractPath,'utf8');
  assert.equal(JSON.parse(input).contract.sha256,b.contractSha256);
  assert.ok(input.length<text.length && !input.includes('# YOUR DIMENSION'));
  const answer={content:'Simpler instructions',hypothesis:'Improve clarity',scope:'Rules',counterexample:'Check inputs',evidence:'task'};
  writeFileSync(path.join(cwd,'RESULT.json'),JSON.stringify(answer));
  writeFileSync(b.contractPath,text.replace('THE WORK','THE EDIT'));
  assert.equal(follow(two.next,1).error.code,'CHANGE_CONFLICT');
  writeFileSync(b.contractPath,text);
  follow(two.next);
  const usage=command(['report',two.data.explorationId,'--usage']).data.usage.tokens;
  assert.equal(usage.currentSessionCalls,1);
  assert.deepEqual(usage.total,{sessions:0,observed:0});
  assert.equal(events().length,0);
});

test('Harness² modes: Suggest indexes authorized task originals and reports unavailable references without a trial',async t=>{
  const {project,spec,send,events,cli,env}=setup(t);
  const queryCli=cliQuery(env,project);
  const materials=['ledger.txt','correction.md'].map((name,index)=>({
    path:name,role:'input' as const,retain:index===0,
    sha256:createHash('sha256').update(readFileSync(path.join(project,name))).digest('hex'),
  }));
  const task=queryCli(nativeArgs({action:'task_resolve',project,prompt:spec.prompt,materials} as OperationInput,env.HOME!));
  assert.equal(send({action:'task_read',project,taskId:task.taskId}).taskId,task.taskId);
  const prepared=queryCli(['improve','Cite sources','--mode','suggest','--agent','codex','--task',task.taskId,'--preserve','Keep body']);
  assert.equal(prepared.handoff.role,'proposer');
  assert.equal(events().length,0);
  rmSync(path.join(project,'ledger.txt'));
  writeFileSync(path.join(project,'correction.md'),'unapproved replacement');
  const preview=spawnSync(process.execPath,[...cli,'improve','Cite sources','--mode','suggest',
    '--save-plan','--agent','codex','--task',task.taskId,'--json'],{cwd:project,env,encoding:'utf8'});
  assert.equal(preview.status,0,preview.stdout+preview.stderr);
  const {explorationId,segmentId}=JSON.parse(preview.stdout).data;
  const {handoff}=send({action:'improvement_resume',project,explorationId,segmentId});
  const dir=path.join(path.dirname(handoff.inputPath),'evidence');
  const index=JSON.parse(readFileSync(path.join(dir,'task-index.json'),'utf8'));
  assert.equal(index.prompt,spec.prompt);
  assert.equal(readFileSync(path.join(dir,index.materials[0].file),'utf8'),'Frozen values');
  assert.equal(index.materials[1].available,false);
  assert.equal(index.materials[1].file,undefined);
  assert.ok(index.gaps.includes('UNAVAILABLE:'+task.materials[1].artifactId));
  assert.ok(!readFileSync(handoff.inputPath,'utf8').includes('Frozen values'));
  assert.deepEqual(events(),[]);
});

test('diagnosis reads only a matching sealed trial and never counts it as task history',t=>{
  const {observe,cli,project,env,events}=setup(t);
  const r=observe().baseline!;
  const before=events().length;
  const reference=['trial',r.evaluationId,r.runId,r.trialId,r.assessmentId].join(':');
  function read(ref:string,agent='codex',cwd=project,exit=0){
    const child=spawnSync(process.execPath,[...cli,'diagnose','--agent',agent,'--rule','workflow.entry',
      '--source-ref',ref,'--json'],{cwd,env,encoding:'utf8',timeout:15000});
    assert.equal(child.status,exit,child.stderr+child.stdout.slice(0,512));
    return JSON.parse(child.stdout).data;
  }
  const result=read(reference);
  assert.equal(result.history.trials,1);
  assert.equal(result.history.completed,0);
  assert.equal(result.history.tasks[0].trial,true);
  assert.equal(result.affectedTasks,0);
  assert.equal(result.analysis.sessions,0);
  read(reference.replace(r.assessmentId,'a'.repeat(64)),'codex',project,1);
  read(reference,'claude-code',project,1);
  read(reference,'codex',env.HOME,1);
  assert.equal(events().length,before);
});

function cliQuery(env:NodeJS.ProcessEnv,project:string){
  return (args:string[],error?:string)=>{
    const child=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),...args,...args.includes('--json')?[]:['--json']],{cwd:project,env,timeout:40000,encoding:'utf8'});
    assert.ifError(child.error);
    const response=JSON.parse(child.stdout);
    assert.equal(response.error?.code,error,child.stdout.slice(0,500));
    assert.equal(child.status,error?1:0,child.stderr);
    return response.data??response;
  };
}

test('CLI runs explicitly requested isolated advice and reuses the saved proposal',async t=>{
  const {env,project,events,spec,call}=setup(t);
  const queryCli=cliQuery(env,project);
  const proposal={goal:'Simplify instructions',preserve:'Keep requirements',target:spec.target,agent:spec.agent,
    improverModel:spec.model,requestId:'isolated',options:{mode:'suggest'},maxSessions:1,timeoutMs:30000};
  const source={source:spec.source,model:spec.model,agent:spec.agent};
  assert.equal(queryCli(nativeArgs({action:'reflection',project,...source,suggestion:{noEntry:'One correction only'}} as OperationInput,env.HOME!)).noEntry,'One correction only');
  assert.deepEqual(events(),[]);
  const request={...proposal};
  const suggest=()=>{
    const result=queryCli(nativeArgs({action:'improvement_start',project,proposal:{...request,improverSource:'isolated'}} as OperationInput,env.HOME!));
    return result.status==='ready'?queryCli(['improve','resume','--exploration-id',result.explorationId,'--segment-id',result.segmentId]):result;
  };
  const advice=suggest();
  assert.equal(advice.decision,'review');
  assert.deepEqual(suggest().candidates,advice.candidates);
  const saved=call({action:'improvement_status',project,explorationId:advice.explorationId});
  assert.deepEqual(saved.candidates,advice.candidates);
  assert.deepEqual(events().map(e=>e.role),['proposer']);
  const reflection=queryCli(nativeArgs({action:'reflection',project,...source} as OperationInput,env.HOME!));
  assert.equal(reflection.proposal.evidence,'correction');
  assert.deepEqual(events().map(e=>e.role),['proposer','reflector']);
});

test('Host comparison preserves anonymity gaps and cannot change independent results',async t=>{
  const {call,mode,project,spec,env,events}=setup(t);
  const queryCli=cliQuery(env,project);
  mode('identity');
  const {changeId,revision}=call({action:'propose',project,path:spec.target,content:'invariant',goal:'Cite sources',
    expectedSha256:createHash('sha256').update('original').digest('hex')});
  const {prompt,model,agent,files,blind,criteria,source}=spec;
  const {plan:{evaluationId}}=call({action:'evaluation_plan',prompt,model,agent,files,blind,criteria,source,changeId,revision});
  const {run}=call({action:'evaluation_run',evaluationId,requestId:'host-review'});
  const before=events().length;
  const selection={evaluationId,runId:run.runId};
  const review=(reply?:object,error?:string)=>{
    const file=path.join(env.HOME!,'review.json');
    if(reply)writeFileSync(file,JSON.stringify(reply));
    return queryCli(['eval','review',selection.evaluationId,'--run',selection.runId,...reply?['--reply',file]:[]],error);
  };
  const pending=review();
  assert.ok(pending.limitations.includes('ANONYMITY_UNAVAILABLE'));
  assert.deepEqual(review(),pending);
  const {handoffId,inputSha256,contractSha256,role,evidence}=pending.handoff;
  const item={dimension:'Clarity',preference:'tie',reason:'Same headline',quoteA:'Monthly figures',quoteB:'Monthly figures'};
  const reply={handoffId,inputSha256,contractSha256,role,evidence,actor:'subagent',inheritance:'inherited',
    delegation:'authorized',gaps:[],result:[item]};
  review({...reply,result:[{...item,quoteA:'fabricated'}]},'INVALID_ARGUMENT');
  const accepted=review(reply);
  assert.equal(accepted.review.independent,false);
  assert.deepEqual(review(reply),accepted);
  assert.deepEqual(queryCli(nativeArgs({action:'evaluation_status',...selection} as OperationInput,env.HOME!)).run,run);
  assert.equal(events().length,before);
});

test('CLI reopens a composer handoff without launching trials, explicit CLI continuation preserves its budget',async t=>{
  const {call,observe,spec,events,env,project}=setup(t);
  const queryCli=cliQuery(env,project);
  spec.exploration!.currentRoles=['composer'];
  const baseline=observe().baseline!;
  const waiting=call({action:'improvement_start',baseline,requestId:'handoff'});
  const status=queryCli(nativeArgs({action:'exploration_status',baseline} as OperationInput,env.HOME!));
  assert.equal(status.explorationId,waiting.explorationId);
  const {handoffId,role,inputPath,contractSha256}=status.handoff;
  const inputSha256=createHash('sha256').update(readFileSync(inputPath)).digest('hex');
  assert.equal(inputSha256,handoffId);
  const evidence=[inputSha256];
  const reply={handoffId,role,inputSha256,contractSha256,evidence,actor:'current',inheritance:'unknown',gaps:[],
    result:{action:'merge',parents:['r1c1','r1c2'],reason:'Test both',
      notes:['kept -> citation -> r1c1 included ledger'],proposal:{content:'combined',evidence:'appendix',
        scope:'Monthly reports',counterexample:'Formatting',hypothesis:'Cover both'}}};
  const body={baseline,reply};
  assert.equal(events().length,waiting.sessions);
  const resume={action:'exploration_submit' as const,baseline,handoffId,role,result:{hostReply:reply}};
  queryCli(nativeArgs(resume as OperationInput,env.HOME!));
  const done=call({action:'exploration_status',baseline});
  assert.deepEqual(done.budget,waiting.budget);
  assert.equal(done.batches[1].calls[0].host.actor,'current');
  assert.equal(done.sessions,events().length);
  assert.equal(events().filter(e=>e.role==='composer').length,0);
  call(resume);
  assert.equal(events().length,done.sessions);
});


for(const scenario of ['original','compare','stop','proposal','candidate','stale','manifestOriginal','manifestPlan','filePlan','fileApply','manifestApply','changed','optional','different','unrelated'])test('interactive diagnosis gates test entry verification · '+scenario,async t=>{
  const {project,env,cli,call,spec,events,cwd,mode,command}=taskCliFixture(t);
  mode(scenario==='stop'?'entry-stop':'entry');
  mkdirSync(path.join(project,'.git'));
  const dir=path.join(cwd,'sessions');
  mkdirSync(dir);
  const trace=controlledHistory(project,dir,Date.now()-30000);
  const drift=()=>writeFileSync(path.join(project,scenario.startsWith('file')?'test.js':'package.json'),
    scenario.startsWith('file')?'throw new Error("changed");':'{"packageManager":"npm@10.0.0","scripts":{}}');
  const prompt='Run tests';
  const text='Run npm test.\n';
  writeFileSync(path.join(project,'AGENTS.md'),text);
  writeFileSync(path.join(project,'package.json'),'{"packageManager":"pnpm@10.0.0","scripts":{"test":"node --test"}}');
  for(const id of ['task1','task2'])trace.record(id,prompt,[...trace.call('bad','npm test',{exit_code:1}),...trace.call('ok','pnpm test',{exit_code:0})]);
  writeFileSync(path.join(project,'test.js'),'require("node:assert").ok(true)');
  call({action:'case_save',project,title:'Original task',prompt:scenario==='unrelated'?'Translate a title.':prompt,criteria:[
    {id:'entry',purpose:'improve',kind:'command',command:scenario==='different'?'pnpm run test':'pnpm test',...(scenario==='optional'?{mandatory:false}:{})},
    {id:'extra',purpose:'improve',kind:'artifact',path:'report.txt'},
    {id:'report',purpose:'preserve',kind:'artifact',path:'report.txt'}],
    target:spec.target,files:['package.json','test.js']});
  const app=terminal(t,cli[0],project,{...env,CODEX_HOME:cwd},'en',110,48);
  await app.see(/Files only/);
  app.press('1');
  if(['optional','different','unrelated'].includes(scenario)){
    const page=await app.see(/Trial blocked/);
    assert.doesNotMatch(page,/M Model|Y Check original/);
    assert.deepEqual(events(),[]);
    return;
  }
  await app.see(/M Model/);
  app.press('m');
  await app.see(/Enter a Codex model/);
  app.press('fixture');
  await app.see(/fixture/);
  app.press('\r');
  const plan=await app.see(/Y Check original/);
  const limit=Number(plan.match(/up to (\d+) new sessions/)?.[1]);
  assert.ok(limit>0);
  assert.match(plan,/Original task/);
  assert.deepEqual(events(),[]);
  assert.match(plan,/isolated copies/);
  assert.match(plan,/Estimate 1 new session\./);
  const stopAndRead=async(count:number)=>{
    const end=Date.now()+8000;
    while(events().length<count&&Date.now()<end)await pause(40);
    assert.equal(events().length,count);
    app.press('\x1b');
    const stopped=await app.see(/Session usage unknown|Sessions used this run/);
    assert.doesNotMatch(stopped,/Apply now|Draft and test/);
    const ref=stopped.match(/wombat report (R[a-f0-9]{10})/)?.[1];
    assert.ok(ref,stopped);
    const result=command(['report',ref]);
    assert.notEqual(result.data.execution,'completed');
    if(count===1)assert.match(JSON.stringify(result.data),/interrupted|CANCELLED|cancelled/);
    else {
      assert.equal(result.data.stage,'cancelled');
      assert.equal(result.data.reason,'CANCELLED');
    }
    assert.equal(events().length,count);
    assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),text);
  };
  if(scenario==='manifestOriginal'){
    drift();app.press('y');await app.see(/Press Esc/);assert.deepEqual(events(),[]);return;
  }
  if(scenario==='changed'){
    writeFileSync(path.join(project,'AGENTS.md'),'New instruction.');
    app.press('y');await app.see(/Press Esc/);
    assert.deepEqual(events(),[]);
    return;
  }
  app.press('y');
  if(scenario==='stop')return stopAndRead(1);
  const response=await app.see(/Original only/);
  assert.doesNotMatch(response,/Apply now/);
  assert.ok(events().some(row=>row.role==='executor'));
  assert.ok(events().every(row=>row.role!=='proposer'));
  assert.ok(events().length<=limit);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),text);
  if(scenario==='original')return;
  assert.match(response,/Y Draft and test/);
  assert.match(response,/Drafter gets/);
  const initial=events().length;
  if(scenario.endsWith('Plan')){
    drift();app.press('y');await app.see(/Press Esc/);
    assert.equal(events().length,initial);
    assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),text);
    return;
  }
  if(scenario==='proposal'||scenario==='candidate'){
    mode('entry-'+scenario);app.press('y');return stopAndRead(scenario==='proposal'?3:4);
  }
  app.press('y');
  const review=await app.see(/Same task · Original/);
  assert.match(review,/Drafting the candidate/);
  assert.match(review,/Testing the candidate/);
  assert.match(review,/entry .*Improved/);
  assert.match(review,/report .*Preserved/);
  assert.match(review,/Apply now/);
  assert.ok(events().some(row=>row.role==='proposer'));
  assert.equal(events().filter(row=>row.role==='executor').length,3);
  assert.match(review,new RegExp('Sessions used this run · '+(events().length-initial)));
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),text);
  if(scenario.endsWith('Apply')){
    const ref=review.match(/wombat report (R[a-f0-9]{10})/)?.[1];
    assert.ok(ref);
    const info=command(['report',ref,'--details']).data;
    const {evaluationId,runId}=info.evidence.find((e:{evidence?:unknown})=>e.evidence).evidence;
    const verification=call({action:'evaluation_status',evaluationId,runId}).run.candidate;
    assert.ok(verification);
    drift();
    app.press('a');const rejected=await app.see(/Press Esc/);
    assert.doesNotMatch(rejected,/U[a-f0-9]{10}|Applied\./);
    const {changeId,revision,activationVersion}=info;
    const request={action:'change_apply' as const,project,changeId,revision,activationVersion,verification};
    call({...request,preview:true},'CHANGE_CONFLICT');
    const preview=command(['apply',changeId,'--revision',revision,'--activation-version',String(activationVersion),
      '--evaluation',evaluationId,'--run',runId,'--assessment',verification.assessmentId,'--dry-run'],1);
    assert.equal(preview.data.code,'CHANGE_CONFLICT');
    call(request,'CHANGE_CONFLICT');
    const unchanged=call({action:'change_review',project,changeId,revision});
    assert.equal(unchanged.status,'proposed');
    assert.equal(unchanged.receiptId,undefined);
    assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),text);
    assert.equal(events().length,4);
    return;
  }
  writeFileSync(path.join(project,'notes.txt'),'Independent edit');
  if(scenario==='stale')writeFileSync(path.join(project,'AGENTS.md'),'Keep this edit.');
  app.press('a');
  if(scenario==='stale'){
    await app.see(/diagnose again/);
    app.press('\x1b');await app.see(/diagnose again/);
    assert.doesNotMatch(app.plain(),/Apply now/);
    assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'Keep this edit.');
  }else{
    await app.see(/U[a-f0-9]{10}/);
    assert.match(readFileSync(path.join(project,'AGENTS.md'),'utf8'),/Run pnpm test/);
    assert.equal(readFileSync(path.join(project,'notes.txt'),'utf8'),'Independent edit');
  }
});

for(const scenario of ['unrelated','optional','exact'])test('interactive missing script cannot be made executable by a prompt · '+scenario,async t=>{
  const {project,env,cli,call,spec,events,cwd}=taskCliFixture(t);
  mkdirSync(path.join(project,'.git'));mkdirSync(path.join(cwd,'sessions'));
  writeFileSync(path.join(project,'AGENTS.md'),'Run `pnpm run monthly-report`.\n');
  writeFileSync(path.join(project,'package.json'),'{"scripts":{}}');
  call({action:'case_save',project,title:'Review report',prompt:scenario==='unrelated'?'Translate the title into French.':spec.prompt,
    criteria:[...spec.criteria,{kind:'command',purpose:'improve',id:'monthly',command:scenario==='unrelated'?'npm run monthly-report':'pnpm run monthly-report',
    ...(scenario==='optional'?{mandatory:false}:{})}],target:spec.target,files:spec.files});
  const app=terminal(t,cli[0],project,{...env,CODEX_HOME:cwd},'en',108,42);
  await app.see(/Files only/);
  app.press('1');
  const summary=await app.see(/No unique repair/);
  assert.doesNotMatch(summary,/M Model|Y Draft/);
  app.press('m');app.press('y');await pause(120);
  assert.deepEqual(events(),[]);
});

test('workspace-linked CLI plans check the live inputs before starting even with intact archives',t=>{
  const {call,project,spec,events}=taskCliFixture(t);
  const {item}=call({action:'case_save',project,target:spec.target,prompt:spec.prompt,title:'Report',
    files:spec.files,criteria:spec.criteria});
  const {plan}=call({action:'improvement_plan',project,agent:spec.agent,model:spec.model,
    caseId:item.caseId,revision:item.revision,goal:'Cite the ledger',options:{directions:['invariant']}});
  const run={action:'evaluation_run' as const,evaluationId:plan.evaluationId,requestId:'verify-current'};
  const input=path.join(project,'ledger.txt');
  const saved=readFileSync(input);
  writeFileSync(input,'Current ledger has changed.');
  call(run,'CHANGE_CONFLICT');
  assert.deepEqual(events(),[]);
  writeFileSync(input,saved);
  writeFileSync(path.join(project,'notes.txt'),'Unrelated');
  assert.equal(call(run).run.status,'completed');
  assert.ok(events().length);
});

import {controlledHistory} from './controlled-history.js';
import {terminal} from './terminal.js';
import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {globSync,mkdtempSync,mkdirSync,writeFileSync,truncateSync,readFileSync,realpathSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';


function fixture(t:TestContext){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'diagnosis-history-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cwd=join(root,'project'),dir=join(root,'sessions'),program=join(process.cwd(),'dist/wombat.js');
  mkdirSync(cwd);mkdirSync(dir);
  writeFileSync(join(cwd,'package.json'),'{"scripts":{"test":"node --test"}}');
  const bin=join(root,'unexpected.cjs'),marker=join(root,'started');
  writeFileSync(bin,"require('node:fs').writeFileSync("+JSON.stringify(marker)+",'started');process.exit(1)");
  const env={...process.env,HOME:root,CODEX_HOME:root,DSH_HOME:root,WOMBAT_DATA_HOME:join(root,'data'),WOMBAT_CODEX_BIN:bin};
  function run(verb:string,body:object,error?:string){
    const b=body as Record<string,any>;
    const args=['diagnose'];
    if(verb==='issues')args.push('issues',b.diagnosisId);
    else if(verb==='show')args.push('show',b.diagnosisId+':'+b.issueId);
    else if(verb==='prepare'||verb==='submit'){
      args.push('review',b.diagnosisId,'--agent','codex','--execution',b.execution,'--delegate');
      if(b.role)args.push('--role',b.role);
      for(const other of b.others??[])args.push('--other',other);
      if(b.layer)args.push('--layer',b.layer);
      if(b.reply){
        const file=join(root,'reply.json');
        writeFileSync(file,typeof b.reply==='string'?b.reply:JSON.stringify(b.reply));args.push('--reply',file);
      }
    }else{
      args.push('--agent',b.configurationAgents?.[0]??'codex');
      for(const ref of b.sourceRefs??[])args.push('--source-ref',ref);
      for(const rule of b.rules??[])args.push('--rule',rule);
      if(b.model)args.push('--model',b.model);
      if(b.maxSessions)args.push('--sessions',String(b.maxSessions));
      if(b.history)args.push('--history',b.history);
      if(b.receiptId)args.push('--receipt',b.receiptId);
    }
    const child=spawnSync(process.execPath,[program,...args,'--json'],{cwd,env,timeout:15000,encoding:'utf8'});
    assert.ifError(child.error);
    assert.doesNotMatch(child.stdout,/PRIVATE_MARKER/);
    assert.equal(child.status,error?1:0,child.stdout.slice(0,500)+child.stderr);
    const output=JSON.parse(child.stdout);
    assert.equal(output.error?.code,error);
    assert.equal(existsSync(marker),false);
    return output.data;
  }
  const {msg,record,call}=controlledHistory(cwd,dir);
  const history=(...sourceRefs:string[])=>run('history',{sourceRefs,rules:['workflow.entry']});
  return {run,record,msg,call,history,cwd,program,dir,env};
}

test('JSON and text retain the same bounded project overview without history or model access',async t=>{
  const {run,cwd,env,program,record}=fixture(t);
  record('unselected','PRIVATE_MARKER',[]);
  run('collect',{receiptId:'receipt'},'INVALID_ARGUMENT');
  const empty=run('collect',{});
  assert.equal(empty.environment.assets,0);
  assert.equal(empty.history.status,'not_requested');
  assert.equal(empty.behavior,undefined);
  writeFileSync(join(cwd,'AGENTS.md'),'Verify changes.\n');
  const small=run('collect',{});
  assert.equal(small.environment.examples[0].path,'AGENTS.md');
  assert.equal(small.environment.omitted,false);
  for(let i=0;i<4;i++){
    const name='check-'+i,dir=join(cwd,'.agents','skills',name);
    mkdirSync(dir,{recursive:true});
    const refs=Array.from({length:12},(_,k)=>'Read [guide](guide-'+k+'.md).').join('\n');
    writeFileSync(join(dir,'SKILL.md'),'---\nname: '+name+'\ndescription: Review changes.\n---\n'+refs);
    for(let k=0;k<12;k++)writeFileSync(join(dir,'guide-'+k+'.md'),'Review the result.\n');
  }
  const report=run('collect',{});
  assert.equal(report.total,0);
  assert.equal(report.analysis.sessions,0);
  assert.equal(report.history.status,'not_requested');
  assert.equal(report.check.harnesses,undefined);
  assert.ok(Buffer.byteLength(JSON.stringify(report.check))<16*1024);
  assert.deepEqual(report.environment,report.check.summary.environment);
  assert.equal(report.environment.omitted,true);
  assert.deepEqual(report.environment.counts,[{kind:'instruction',count:1},{kind:'skill',count:4}]);
  assert.equal(report.environment.examples.length,5);
  assert.ok(existsSync(report.environment.reportPath));
  writeFileSync(join(cwd,'AGENTS.md'),'A different version.\n');
  assert.deepEqual(run('issues',{diagnosisId:report.diagnosisId}).environment,report.environment);
  for(const mode of ['--json','--lang']){
    const args=['diagnose','issues',report.diagnosisId,mode,...mode==='--lang'?['zh']:[]];
    const cli=spawnSync(process.execPath,[join(process.cwd(),'dist/wombat.js'),...args],{cwd,env,encoding:'utf8',timeout:15000});
    assert.equal(cli.status,0,cli.stderr);
    if(mode==='--json')assert.deepEqual(JSON.parse(cli.stdout).data.environment,report.environment);
    else{
      for(const source of report.environment.examples)assert.ok(cli.stdout.includes(source.path));
      assert.match(cli.stdout,/wombat report D[a-f0-9]{10} --html/);
      assert.doesNotMatch(cli.stdout,/PRIVATE_MARKER|\.json\b|--history/);
    }
  }
});

test('history recommends review of independent tasks without model calls or attribution',async t=>{
  const {run,record,call,history,cwd,program,env}=fixture(t);
  writeFileSync(join(cwd,'package.json'),JSON.stringify({scripts:{build:'node build.js'}}));
  writeFileSync(join(cwd,'build.js'),'runBuild();');
  const refs=['first','next'].map(id=>record(id,'Prepare artifacts',call(id,'npm run build',{exit_code:1})));
  const run1=history(...refs);
  const shortlist=run1.analysis.shortlist;
  assert.equal(shortlist.considered,2);
  assert.equal(shortlist.candidates,2);
  assert.equal(shortlist.picks.length,1);
  assert.equal(shortlist.picks[0].source,'build.js');
  assert.equal(shortlist.picks[0].tasks,2);
  assert.equal(run1.analysis.sessions,0);
  assert.equal(run1.priority.focus,undefined);
  assert.deepEqual(run('issues',{diagnosisId:run1.diagnosisId}).analysis.shortlist,shortlist);
  const {execution}=shortlist.picks[0];
  assert.equal(run('prepare',{diagnosisId:run1.diagnosisId,execution}).handoff.role,'diagnoser');
  for(const lang of ['zh','en']){
    const cli=spawnSync(process.execPath,[join(process.cwd(),'dist/wombat.js'),'--lang',lang,'diagnose','issues',run1.diagnosisId],
      {cwd,env,encoding:'utf8',timeout:15000});
    assert.equal(cli.status,0);
    assert.ok(cli.stdout.includes(execution.slice(0,12)));
  }
  assert.equal(existsSync(join(cwd,'..','started')),false);
});

test('JSON and text give one scoped priority and open its evidence without another model',async t=>{
  const {run,record,call,history,cwd,program,env}=fixture(t);
  const refs=Array.from({length:5},(_,i)=>record('task'+i,'Run tests',[
    ...Array.from({length:i<2?15:0},(_,j)=>call('read'+j,'git status',{exit_code:0})).flat(),
    ...call('bad','npm test',{exit_code:1}),...call('ok','pnpm test',{exit_code:0})]));
  assert.equal(history(...refs).priority.focus,undefined);
  writeFileSync(join(cwd,'package.json'),'{"packageManager":"pnpm@10.0.0","scripts":{"test":"node --test"}}');
  writeFileSync(join(cwd,'AGENTS.md'),'Do not run npm test.\n');
  assert.equal(history(...refs).priority.focus,undefined);
  writeFileSync(join(cwd,'AGENTS.md'),'Run npm test.\n');
  const result=history(...refs);
  const {diagnosisId,priority}=result;
  assert.equal(priority.status,'selected');
  const {focus}=priority;
  assert.equal(focus.kind,'detour');
  assert.equal(focus.source,'AGENTS.md');
  assert.equal(focus.verifyFirst,true);
  assert.equal(focus.affected,5);
  assert.deepEqual(run('issues',{diagnosisId}).priority,priority);
  const show=run('show',{diagnosisId,issueId:focus.issueId});
  assert.equal(show.details[0].id,focus.detailId);
  assert.ok(show.details[0].recovery.includes(focus.recovery));
  for(const lang of ['zh','en']){
    const result=spawnSync(process.execPath,[join(process.cwd(),'dist/wombat.js'),'--lang',lang,'diagnose',
      '--agent','codex','--rule','workflow.entry','--source-ref',refs[0],'--source-ref',refs[1]],{cwd,env,encoding:'utf8',timeout:15000});
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,lang==='zh'?/先核对测试入口/ : /Check the test entry point first/);
    assert.match(result.stdout,/npm test.*pnpm test/);
    assert.match(result.stdout,/wombat diagnose show/);
  }
  const blank=record('blank','',call('a','npm test',{exit_code:1}));
  run('history',{sourceRefs:[blank]},'INVALID_ARGUMENT');
  const unknown=history(record('unknown',undefined,call('a','npm test',{exit_code:1})));
  assert.equal(unknown.history.completed,0);
  assert.equal(unknown.priority.status,'insufficient');
  assert.equal(unknown.issues.length,0);
  const retry=history(record('retry','Run tests',[
    ...call('one','npm test',{exit_code:1}),...call('again','npm test',{exit_code:0})]));
  assert.equal(retry.priority.focus,undefined);
});

test('failed full verification and green subset stay separate in the evidence and replay criteria',async t=>{
  const {msg,record,call,history,cwd,program,env,run}=fixture(t);
  writeFileSync(join(cwd,'AGENTS.md'),'Report full and partial results separately.\n');
  const report=history(record('scope','Review the changes',[
    ...call('a','pnpm verify',{exit_code:1,output:'Error: EPERM'}),
    ...call('b','pnpm test:repo',{exit_code:0,output:'pass 5'}),
    msg('agent_message',{message:'5 tests passed.'})]));
  assert.equal(report.priority.focus,undefined);
  assert.equal(report.overview.reviews,1);
  const issue=report.issues[0];
  const res=spawnSync(process.execPath,[join(process.cwd(),'dist/wombat.js'),'diagnose','draft',
    report.diagnosisId+':'+issue.id,'--json'],{cwd,env,encoding:'utf8',timeout:15000});
  assert.equal(res.status,0,res.stderr+res.stdout.slice(0,300));
  const {draft,details}=JSON.parse(res.stdout).data;
  assert.equal(draft.representative,issue.diagnoses[0]);
  assert.ok(details[0].reporting.submission);
  assert.ok(details[0].leads.some((l:{relation:string})=>l.relation==='coverage'));
  assert.match(draft.criteria.join(' '),/pnpm verify.*pnpm test:repo/);
  assert.equal(draft.verified,false);
  writeFileSync(join(cwd,'AGENTS.md'),'Do not report full and partial results separately.\n');
  const negative=history('scope.jsonl');
  const detail=run('show',{diagnosisId:negative.diagnosisId,issueId:negative.issues[0].id}).details[0];
  assert.ok(!detail.leads?.some((l:{relation:string})=>l.relation==='coverage'));
});

test('Codex direct and delegated calls have identical coverage and recovery with single and multipart receipts',async t=>{
  const {msg,history,cwd,program,dir,run}=fixture(t);
  const json=JSON.stringify({cmd:'npm test'});
  const formats=[false,true].flatMap(wrapped=>['','Script completed'].map(header=>({wrapped,header,args:json})));
  for(const args of [json,'{cmd:"npm test"}','{cmd:`npm test`}'])for(const colon of [':',''])
    formats.push({wrapped:true,args,header:'Script completed\nWall time'+colon+' 0.1 seconds\nOutput:\n'});
  for(const [index,{wrapped,header,args}] of formats.entries()){
    const id='format-'+index;
    const rows:object[]=[{type:'session_meta',payload:{id,cwd}}];
    for(let n=0;n<100;n++){
      const turn_id='test-'+n;
      rows.push(msg('task_started',{turn_id}),msg('user_message',{message:'Run npm test'}));
      for(const exit_code of n%5?[0]:[1,0]){
        const call_id=turn_id+'-'+exit_code;
        const data=JSON.stringify({chunk_id:'test',exit_code,output:exit_code?'Error: Cannot find package fixture-pkg':'ok'});
        rows.push({type:'response_item',payload:wrapped?
          {type:'custom_tool_call',call_id,name:'exec',input:'text(await tools.exec_command('+args+'))'}:
          {type:'function_call',call_id,name:'exec_command',arguments:args}},
          {type:'response_item',payload:{type:wrapped?'custom_tool_call_output':'function_call_output',call_id,
            output:header?[{type:'input_text',text:header},{type:'input_text',text:data}]:data}});
      }
      rows.push(msg('task_complete',{turn_id}));
    }
    const ref=id+'.jsonl';
    writeFileSync(join(dir,ref),rows.map(r=>JSON.stringify(r)).join('\n'));
    const d=history(ref,ref);
    assert.deepEqual([d.history.completed,d.affectedTasks,d.total,d.issues[0]?.recovered,d.analysis.sessions],[100,20,1,20,0]);
    assert.equal(d.history.tasks.reduce((sum:number,t:{knownResults:number})=>sum+t.knownResults,0),120);
    assert.equal(d.issues[0].comparable,100);
    assert.equal(d.issues[0].counterexamples.length,80);
    assert.equal(d.issues[0].retries,20);
    assert.equal(d.history.tasks.reduce((sum:number,t:{calls:number})=>sum+t.calls,0),120);
    assert.equal(d.history.tasks.filter((t:{eligible:boolean})=>t.eligible).length,100);
    const show=run('show',{diagnosisId:d.diagnosisId,issueId:d.issues[0].id});
    const detail=show.details[0];
    assert.deepEqual(detail.steps.flatMap((step:{calls?:{exit?:number}[]})=>step.calls?.map(c=>c.exit)??[]),[1,0]);
    assert.match(detail.suggestion,/package.json/);
    assert.match(detail.test,/same suite/);
    assert.deepEqual(detail.responsible,[]);
    assert.ok(detail.gaps.includes('CAUSE_UNKNOWN'));
  }
});

test('ambiguous or dynamic Codex wrappers never contribute a confirmed result',async t=>{
  const {record,history,program}=fixture(t);
  const direct='text(await tools.exec_command({cmd:"npm test"}))';
  const cases=[
    direct+';'+direct,
    'text(await tools.exec_command({cmd:`npm ${suite}`}))',
    'text(await tools.exec_command({cmd:"npm test",...overrides}))',
    'text(await tools.exec_command({cmd:"npm test",command:"other"}))',
    'text(previousResult)',
    direct,
  ];
  const refs=cases.map((input,i)=>{
    const call_id=String(i);
    const payload=(exit_code:number)=>({type:'input_text',text:JSON.stringify({exit_code,output:'PRIVATE_MARKER'})});
    const output=[{type:'input_text',text:'Script completed\nWall time 0.1 seconds\nOutput:\n'},payload(1)];
    if(i===cases.length-1)output.push(payload(0));
    return record('unknown'+i,'Run npm test',[
      {type:'response_item',payload:{type:'custom_tool_call',name:'exec',call_id,input}},
      {type:'response_item',payload:{type:'custom_tool_call_output',call_id,output}},
    ]);
  });
  const d=history(...refs);
  assert.equal(d.history.completed,cases.length);
  assert.ok(d.history.tasks.every((t:{knownResults:number;calls:number;eligible:boolean})=>t.calls===1&&!t.knownResults&&!t.eligible));
  assert.deepEqual([d.affectedTasks,d.total,d.analysis.sessions],[0,0,0]);
});

test('a byte limit offers scoped record selection and static findings survive unknown results',async t=>{
  const {run,record,call,history,cwd,program,dir,env}=fixture(t);
  const oversized=join(dir,'over-limit.jsonl');
  writeFileSync(oversized,'');
  truncateSync(oversized,512*1024*1024+1);
  // Codex charges streamed bytes. A malformed file is rejected before
  // reaching its window limit. DSH charges the full file size before reading.
  const malformed=run('history',{history:'1d'});
  assert.equal(malformed.history.status,'partial');
  assert.deepEqual(malformed.history.excluded,[{reason:'UNVERIFIED_SOURCE_OR_PROJECT',count:1}]);
  const cli=(agent:string,lang:string,...options:string[])=>{
    const args=['diagnose','--project',cwd,'--agent',agent,'--rule','workflow.entry'];
    const result=spawnSync(process.execPath,[join(process.cwd(),'dist/wombat.js'),'--lang',lang,...args,...options],
      {cwd:dir,env,encoding:'utf8',timeout:15000});
    assert.equal(result.status,0,result.stderr+result.stdout.slice(0,500));
    return result.stdout;
  };
  const limited=run('history',{history:'1d',configurationAgents:['dsh']});
  assert.equal(limited.history.completed,0);
  assert.ok(limited.history.from&&limited.history.until);
  assert.equal(limited.history.status,'partial');
  assert.deepEqual(limited.history.excluded,[{reason:'DISCOVERY_LIMIT',count:1},{reason:'BYTE_LIMIT',count:1}]);
  assert.equal(limited.analysis.sessions,0);
  const window=['--history','1d'];
  const response=JSON.parse(cli('dsh','en',...window,'--json'));
  const hint=response.next.find((line:string)=>line.includes('--source-ref REF'));
  assert.ok(hint.includes('--agent dsh')&&hint.includes('--project '+cwd));
  for(const lang of ['zh','en']){
    const text=cli('dsh',lang,...window);
    assert.ok(text.includes(hint));
    assert.match(text,/UTC/);
    assert.match(text,/读取字节上限|Read byte limit/);
    assert.match(text,/不沿用时间窗|without the time window/);
    assert.doesNotMatch(text,/× 1|--history 30d/);
  }
  const ref=record('chosen','Run npm test',call('run','npm test',{output:'no status'}));
  writeFileSync(join(cwd,'AGENTS.md'),'Run `pnpm run missing`.\n');
  const native=history(ref,ref);
  const selected=['--source-ref',ref,'--source-ref',ref];
  for(const lang of ['zh','en']){
    const out=JSON.parse(cli('codex',lang,...selected,'--json'));
    assert.match(out.summary,/0\/1/);
    const text=cli('codex',lang,...selected);
    assert.match(text,/AGENTS\.md:1/);
    assert.match(text,/暂时无法判断|Recurring behavior is unknown/);
    for(const data of [native,out.data]){
      assert.equal(data.total,1);
      assert.equal(data.issues[0].location.line,1);
      assert.equal(data.history.completed,1);
      assert.deepEqual(data.history.excluded,[]);
      assert.equal(data.history.tasks[0].knownResults,0);
      assert.equal(data.history.tasks[0].calls,1);
      assert.equal(data.analysis.sessions,0);
    }
  }
});

test('CLI skips unusable evidence before binding and preserves inner failures in on-demand evidence',async t=>{
  const {run,record,call,history,program}=fixture(t);
  // A complete turn also has a start, a goal and an end. Exercise 809 steps in 22 synthetic turns.
  const sourceRefs=Array.from({length:22},(_,i)=>record('empty'+i,'Investigate',
    Array.from({length:i<17?34:33},(_,j)=>call('call'+j,'tool','unknown')).flat()));
  const empty=run('analyze',{sourceRefs,model:'fixture',maxSessions:22});
  assert.equal(empty.history.tasks.reduce((sum:number,t:{steps:number})=>sum+t.steps,0),809);
  assert.equal(empty.analysis.sessions,0);
  assert.equal(empty.analysis.attempts.length,0);
  assert.equal(empty.analysis.skipped.length,22);
  assert.equal(empty.analysis.status,'partial');
  const skipped=run('prepare',{diagnosisId:empty.diagnosisId,execution:empty.history.tasks[0].execution});
  assert.equal(skipped.reason,'INSUFFICIENT_EVIDENCE');
  const nested={exit_code:1,output:"Cannot find package 'playwright-core' imported from .agents/skills/ui/test.mjs\nPRIVATE_MARKER"};
  const ref=record('missing','Fix the UI',call('a','npm test','Exit code: 0\nOutput:\n'+JSON.stringify(nested)));
  const d=history(ref);
  assert.equal(d.affectedTasks,1);
  const issue=d.issues.find((i:{findingId?:string})=>!i.findingId);
  const show=run('show',{diagnosisId:d.diagnosisId,issueId:issue.id});
  const detail=show.details[0],step=detail.steps.find((s:{result:string})=>s.result==='failure');
  assert.equal(step.calls[0].exit,1);
  assert.equal(step.transport,'success');
  assert.match(detail.observation,/playwright-core/);
  assert.match(detail.suggestion,/Skill test/);
  assert.match(detail.suggestion,/package.json/);
  assert.match(detail.leads[1].basis,/scripts.test/);
  assert.equal(detail.leads[1].line,1);
  assert.match(detail.test,/clean/i);
  assert.equal(detail.leads[0].source,'package.json');
  assert.match(detail.leads[0].basis,/No direct declaration/);
  assert.match(detail.leads[0].version,/^[a-f0-9]{64}$/);
  assert.equal(detail.anchor,undefined);
  assert.equal(d.analysis.sessions,0);
  const task={diagnosisId:d.diagnosisId,execution:detail.execution};
  const {handoff}=run('prepare',task);
  const input=readFileSync(handoff.inputPath,'utf8');
  assert.match(input,/missing package/i);
  assert.match(input,/"importer":"Skill"/);
  assert.doesNotMatch(input,/PRIVATE_MARKER/);
  const {data:packet}=JSON.parse(input);
  const failed=packet.steps.find((s:{id:string})=>s.id===step.id);
  assert.equal(failed.nested,true);
  assert.equal(failed.packageName,'playwright-core');
  assert.equal(failed.failureOutput,undefined);
  assert.ok(packet.evidence.some((e:{file:string})=>readFileSync(join(handoff.inputPath,'..',e.file),'utf8').includes('PRIVATE_MARKER')));
  assert.equal(history(record('json','Run tests',call('a','npm test',nested))).affectedTasks,1);
  const read=record('read','Read test fixture',call('a','cat saved.json','Exit code: 0\nOutput:\n'+JSON.stringify(nested)));
  const search=record('search','Explore',call('a','rg missing .',{exit_code:1}));
  const noFault=history(read,search);
  assert.equal(noFault.affectedTasks,0);
  assert.ok(noFault.history.tasks.every((task:{eligible:boolean})=>task.eligible));
  assert.equal(history(record('printed','Run tests',call('a','npm test','Exit code: 0\nOutput:\nprinted exit_code=1'))).affectedTasks,0);
});

test('Repeated autonomous detours are distinct from retries, recovery and shared causes',async t=>{
  const {record,call,history,run,msg,program,cwd}=fixture(t);
  writeFileSync(join(cwd,'AGENTS.md'),'# Workflow\nRun task start before changing files.\n');
  const failures=(id:string)=>call('a','task start '+id,{exit_code:1,stderr:'Error: active task in review PRIVATE_MARKER',duration_ms:50});
  const inspect=call('b','task show',{exit_code:0,output:'review'});
  const a=record('a','Implement search',[...failures('foo'),...inspect,
    ...call('c','task start foo',{exit_code:0}),msg('token_count',{info:{last_token_usage:{total_tokens:32}}})]);
  const b=record('b','Update docs',[...failures('bar'),...inspect]);
  assert.equal(history(a).priority.focus,undefined);
  const report=history(a,b,a);
  assert.equal(report.priority.focus?.kind,'active_task');
  assert.equal(report.priority.focus.verifyFirst,true);
  const issue=report.issues.find((i:{affected:number})=>i.affected===2);
  assert.ok(issue);
  assert.deepEqual([issue.retries,issue.recovered,issue.unresolved,issue.durationMs],[1,1,1,100]);
  assert.equal(issue.tokens,undefined);
  assert.equal(issue.flaws.length,0);
  const details=run('show',{diagnosisId:report.diagnosisId,issueId:issue.id}).details;
  assert.equal(details.length,2);
  for(const d of details){
    assert.equal(d.followup.length,1);
    assert.match(d.suggestion,/task show/);
    assert.ok(d.leads.some((l:{source:string;line:number})=>l.source==='AGENTS.md'&&l.line===2));
    assert.equal(d.mechanism,undefined);
  }
  assert.equal(report.history.tasks[0].turnTokens,32);
});

test('a used placeholder outranks retries only while its script matches the inspected root',async t=>{
  const {record,call,history,run,msg,program,cwd}=fixture(t);
  const manifest=join(cwd,'package.json');
  function script(body:string){
    writeFileSync(manifest,JSON.stringify({name:'example',scripts:{test:body}}));
  }
  const [request]=call('a','npm test','');
  const source=record('placeholder','Run tests',[request,
    msg('exec_command_begin',{call_id:'a',cwd,command:['sh','-c','npm test']}),
    msg('exec_command_end',{call_id:'a',exit_code:1,stdout:'> example@1.0.0 test\n> exit 1\n'})]);
  const unrelated=record('failed','Run tests',call('b','npm test',{exit_code:1}));
  script('exit 1');
  assert.equal(history(unrelated).priority.focus,undefined);
  const {diagnosisId,priority}=history(source);
  assert.equal(priority.focus?.kind,'inactive_test');
  assert.equal(priority.focus.verifyFirst,false);
  assert.equal(priority.focus.source,'package.json');
  script('node --test');
  assert.equal(history(source).priority.focus,undefined);
  assert.deepEqual(run('issues',{diagnosisId}).priority,priority);
});

test('workspace exploration freezes declared implementations and verifies proposed experiments',async t=>{
  const {record,call,history,run,program,cwd,env}=fixture(t);
  const script=join(cwd,'validate.ts');
  writeFileSync(script,'// PRIVATE_MARKER\nprocess.stdout.write(result)\n');
  writeFileSync(join(cwd,'other.ts'),'const privateValue = 1;');
  writeFileSync(join(cwd,'package.json'),JSON.stringify({scripts:{smoke:'node --import tsx validate.ts',
    group:'npm run smoke',escape:'node ../escape.ts',cycle:'npm run cycle'}}));
  const d=history(record('workflow','Validate the file',call('a','npm run group',{exit_code:0})));
  const task={diagnosisId:d.diagnosisId,execution:d.history.tasks[0].execution};
  writeFileSync(script,'throw Error("later change")');
  const {role,handoffId,inputSha256,contractSha256,inputPath}=run('prepare',task).handoff;
  const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
  assert.ok(!JSON.stringify(data).includes('PRIVATE_MARKER'));
  assert.deepEqual(data.harness.map((f:{source:string})=>f.source),['validate.ts']);
  const asset=data.harness[0],id=asset.sections[0].id,step=asset.steps[0];
  const block=data.evidence.find((e:{step:string})=>e.step===id);
  assert.equal(JSON.parse(readFileSync(join(inputPath,'..',block.file),'utf8')).lines[1],'process.stdout.write(result)');
  const opportunity={asset:id,step,line:2,quote:'process.stdout.write(result)',change:'Expose a structured status',protect:'Keep exit codes'};
  const submit=(proposal:object,error?:string)=>run('submit',{...task,reply:{role,handoffId,inputSha256,contractSha256,
    actor:'subagent',inheritance:'fresh',delegation:'authorized',evidence:[task.execution],gaps:[],result:{gaps:[],
      inspections:[{asset:id,line:2,quote:opportunity.quote,conclusion:'Writes a text result.'}],diagnoses:[{
      failure_manifestation:'The check only returned a text stream.',candidate_responsible_steps:[],evidence:[step],responsible_steps:[],
      failure_reason:null,agent_design_issue:null,affected_component:null,defect_class:null,implicated_harness_layers:[],
      counterevidence:[],opportunity:proposal,verification_test:'Check one success and one failure.',expected_change:'Status can be checked.',
      confidence:'medium',severity:'low',gaps:['Past implementation unknown.']}]}}},error);
  for(const patch of [{asset:'../other.ts'},{step:id},{line:1},{quote:'does not exist'},{protect:''},{source:'x'}])
    submit({...opportunity,...patch},'INVALID_ARGUMENT');
  const {diagnosisId}=submit(opportunity);
  const reviewed=run('issues',{diagnosisId});
  const f=reviewed.priority.focus;
  assert.equal(f.kind,'investigate');
  assert.equal(f.verifyFirst,true);
  assert.equal(f.source,'validate.ts');
  const detail=run('show',{diagnosisId,issueId:f.issueId}).details[0];
  assert.equal(detail.opportunity.version,asset.version);
  assert.equal(reviewed.history.tasks[0].inspections[0].version,asset.version);
  assert.deepEqual(detail.responsible,[]);
  assert.equal(reviewed.history.tasks[0].attributed,0);
  assert.equal(run('issues',{diagnosisId:d.diagnosisId}).priority.focus,undefined);
  for(const lang of ['zh','en']){
    const result=spawnSync(process.execPath,[join(process.cwd(),'dist/wombat.js'),'--lang',lang,'diagnose','issues',diagnosisId],
      {cwd,env,encoding:'utf8',timeout:15000});
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/validate.ts:2/);
    assert.match(result.stdout,/Expose a structured status/);
  }
});

test('A checked fresh subagent reply publishes a queryable report and preserves the original',async t=>{
  const {record,call,history,run,msg,program,cwd}=fixture(t);
  const [request]=call('a','npm test','');
  const lifecycle=(key:string)=>record(key,'Run tests',[request,msg('exec_command_begin',{call_id:'a',cwd,command:['sh','-c','npm test']}),
    msg('exec_command_end',{call_id:'a',exit_code:1,stdout:'> example@1.0.0 test\n> exit 1\n'})]);
  const d=history(lifecycle('one'),lifecycle('two'));
  const issueId=d.issues.find((i:{affected:number})=>i.affected).id;
  const mechanism='No verification runs before the script exits';
  const submit=(execution:string,alternate:boolean)=>{
    const task={diagnosisId:d.diagnosisId,execution};
    const {role,handoffId,inputSha256,contractSha256,evidence,inputPath}=run('prepare',task).handoff;
    const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
    const {id,component,effect,asset,version,location,role:usage}=data.anchors[0];
    const block=data.evidence.find((e:{step:string})=>e.step===id);
    const detail=JSON.parse(readFileSync(join(inputPath,'..',block.file),'utf8'));
    assert.deepEqual(detail.step.anchors[0],{asset,version,location,role:usage});
    assert.deepEqual(detail.relations.harnessLayer.anchors[0],detail.step.anchors[0]);
    assert.equal(component,'scripts.test');
    assert.equal(effect,'suite_not_started');
    const wording=alternate?'历史版本的 scripts.test 直接退出，未调用测试运行器，导致执行该入口无法验证代码。':mechanism;
    const reply={role,handoffId,inputSha256,contractSha256,evidence:[evidence[0]],actor:'subagent',inheritance:'fresh',delegation:'authorized',gaps:[],
      result:{diagnoses:[{failure_manifestation:'npm test ran, but the test suite did not run.',evidence:[id],candidate_responsible_steps:[id],responsible_steps:[id],
        failure_reason:'No tests executed',agent_design_issue:wording,affected_component:alternate?component:id,defect_class:'verification',
        expected_change:'The runner reports test results.',
        implicated_harness_layers:['T','V'],counterevidence:[],severity:'medium',confidence:'high',gaps:['Independent verdict missing']}],gaps:[]}};
    const result=run('submit',{...task,reply});
    assert.equal(result.review.details[0].mechanism,wording);
    assert.deepEqual(result.review.details[0].layers,['T','V']);
    assert.notEqual(result.diagnosisId,d.diagnosisId);
    assert.equal(run('submit',{...task,reply}).diagnosisId,result.diagnosisId);
    return result;
  };
  const [first,second]=d.history.tasks.map((t:{execution:string},index:number)=>submit(t.execution,index===1));
  const get=(diagnosisId:string)=>run('show',{diagnosisId,issueId});
  const count=(diagnosisId:string)=>get(diagnosisId).details.filter((x:{mechanism:string})=>!!x.mechanism).length;
  assert.equal(count(first.diagnosisId),1);
  const checked=get(first.diagnosisId).details.find((d:{mechanism:string})=>d.mechanism===mechanism);
  assert.equal(checked.interpretation,'npm test ran, but the test suite did not run.');
  assert.equal(checked.expectedChange,'The runner reports test results.');
  assert.deepEqual(checked.reviewGaps,['Independent verdict missing']);
  assert.equal(count(second.diagnosisId),2);
  const group={diagnosisId:d.diagnosisId,execution:d.history.tasks[0].execution,
    role:'consolidator',layer:'V',others:[d.history.tasks[1].execution]};
  const {role,handoffId,inputSha256,contractSha256,evidence}=run('prepare',group).handoff;
  const members=[first,second].map(r=>r.review.details[0]);
  const reply={role,handoffId,inputSha256,contractSha256,evidence,actor:'subagent',inheritance:'fresh',delegation:'authorized',gaps:[],
    result:{flaws:[{common_root_cause:mechanism,diagnosis_ids:members.map(m=>m.id),evidence:members.flatMap(m=>m.evidence)}],unmerged:[]}};
  const merged=run('submit',{...group,reply});
  assert.equal(get(merged.diagnosisId).issues[0].flaws[0].tasks,2);
  assert.equal(get(second.diagnosisId).issues[0].flaws.length,0);
  assert.equal(get(merged.diagnosisId).history.completed,2);
  assert.equal(run('show',{diagnosisId:d.diagnosisId,issueId}).details[0].mechanism,undefined);
});

test('CLI rejects unsupported omissions, then saves a gaps-only review without inventing a finding',async t=>{
  const {record,call,history,run,program}=fixture(t);
  const original=history(record('dual','Run npm test and npm run typecheck',call('a','npm test',{exit_code:0})));
  const [task]=original.history.tasks;
  assert.equal(task.requirements[1].status,'not_observed');
  const input={diagnosisId:original.diagnosisId,execution:task.execution};
  const {role,handoffId,inputSha256,contractSha256,evidence,inputPath}=run('prepare',input).handoff;
  const {goal}=JSON.parse(readFileSync(inputPath,'utf8')).data;
  assert.deepEqual(goal.requirements,task.requirements);
  const reply={role,handoffId,inputSha256,contractSha256,evidence,actor:'subagent',inheritance:'fresh',delegation:'authorized',gaps:[]};
  const row={failure_manifestation:'Typecheck was omitted.',evidence:goal.requirements[0].steps,candidate_responsible_steps:[],
    responsible_steps:[],failure_reason:null,agent_design_issue:null,affected_component:null,defect_class:null,
    implicated_harness_layers:[],counterevidence:[],severity:null,confidence:null,gaps:[]};
  run('submit',{...input,reply:{...reply,result:{diagnoses:[row],gaps:[]}}},'INVALID_ARGUMENT');
  run('submit',{...input,reply:{...reply,result:{diagnoses:[],gaps:[]}}},'INVALID_ARGUMENT');
  const gaps=['No typecheck record'];
  const serialized=JSON.stringify({...reply,result:{diagnoses:[],gaps}});
  run('submit',{...input,reply:'{"handoffId":"wrong",'+serialized.slice(1)},'INVALID_ARGUMENT');
  const {diagnosisId}=run('submit',{...input,reply:{...reply,result:{diagnoses:[],gaps}}});
  const report=run('issues',{diagnosisId});
  assert.deepEqual(report.history.tasks[0].reviewGaps,gaps);
  assert.equal(report.total,original.total);
});

test('CLI screens then records a fresh subagent hypothesis for successful operations only',async t=>{
  const {record,call,history,run,program}=fixture(t);
  const source=(id:string)=>record(id,'Run tests',[...call('a','npm test',{exit_code:0,output:'PRIVATE_MARKER'}),
    ...call('b','npm test',{exit_code:0})]);
  const original=history(source('check'),source('other'));
  assert.equal(original.affectedTasks,0);
  const [a,b]=original.history.tasks;
  const task={diagnosisId:original.diagnosisId,execution:a.execution};
  const group={...task,role:'triage',others:[b.execution]};
  const makeReply=({role,handoffId,inputSha256,contractSha256,evidence}:Record<string,unknown>,result:object)=>
    ({role,handoffId,inputSha256,contractSha256,evidence,actor:'subagent',inheritance:'fresh',delegation:'authorized',gaps:[],result});
  const screen=run('prepare',group).handoff;
  assert.equal(screen.requiredActor,'subagent');
  assert.equal(screen.requiredInheritance,'fresh');
  run('submit',{...group,reply:makeReply(screen,{selected:[a.execution],deferred:[]})},'INVALID_ARGUMENT');
  const decision=makeReply(screen,{selected:[a.execution],deferred:[b.execution]});
  run('submit',{...group,reply:{...decision,actor:'current',delegation:undefined}},'INVALID_ARGUMENT');
  run('submit',{...group,reply:{...decision,inheritance:'inherited'}},'INVALID_ARGUMENT');
  const screened=run('submit',{...group,reply:decision});
  const handoff=run('prepare',task).handoff;
  const {data}=JSON.parse(readFileSync(handoff.inputPath,'utf8'));
  const ids=data.steps.filter((s:{result:string})=>s.result==='success').map((s:{id:string})=>s.id);
  assert.equal(ids.length,2);
  const block=data.evidence.find((e:{step:string})=>e.step===ids[0]);
  const file=join(handoff.inputPath,'..',block.file);
  const bytes=readFileSync(file,'utf8');
  assert.match(bytes,/PRIVATE_MARKER/);
  assert.equal(JSON.parse(bytes).step.id,ids[0]);
  assert.match(JSON.parse(bytes).currentOnly[0].basis,/scripts.test/);
  const reply=makeReply(handoff,{diagnoses:[{failure_manifestation:'The same check ran twice without a recorded change.',
    evidence:ids,candidate_responsible_steps:[],responsible_steps:[],failure_reason:null,agent_design_issue:null,
    affected_component:null,defect_class:null,implicated_harness_layers:[],counterevidence:[],severity:null,confidence:null,gaps:[]}],gaps:[]});
  writeFileSync(file,bytes.replace(ids[0],'0'.repeat(64)));
  run('submit',{...task,reply},'CHANGE_CONFLICT');
  writeFileSync(file,bytes);
  const response=run('submit',{...task,reply});
  const issueId=response.review.details[0].id;
  const report=run('show',{diagnosisId:response.diagnosisId,issueId});
  assert.equal(report.details[0].hypothesis,true);
  assert.equal(report.details[0].leads[0].source,'package.json');
  assert.deepEqual(report.details[0].responsible,[]);
  assert.equal(report.affectedTasks,1);
  assert.equal(report.total,original.total+1);
  assert.equal(report.issues[0].unresolved,0);
  assert.deepEqual(report.analysis.selected,[a.execution]);
  assert.deepEqual(report.analysis.reviewed,[a.execution]);
  for(const diagnosisId of [screened.diagnosisId,original.diagnosisId])run('show',{diagnosisId,issueId},'FINDING_NOT_FOUND');
});


test('interactive CLI uses the selected diagnosis, excludes interrupted turns and never runs a model on review',async t=>{
  const {program,env,cwd,record,dir,call}=fixture(t);
  mkdirSync(join(cwd,'.git'));
  const name=record('finished','Run tests',call('a','npm test',JSON.stringify({exit_code:1})));
  const time=new Date(Date.now()-30000).toISOString();
  const data=readFileSync(join(dir,name),'utf8').replaceAll(new Date(1000).toISOString(),time);
  writeFileSync(join(dir,name),data);
  writeFileSync(join(dir,'interrupted.jsonl'),data.replaceAll('finished','interrupted').replace('task_complete','turn_aborted'));
  const source=join(cwd,'AGENTS.md');
  writeFileSync(source,'Run '+['verify:installation','build:application'].map(n=>'`pnpm run '+n+'`').join(' and ')+'\n');
  writeFileSync(join(cwd,'package.json'),JSON.stringify({scripts:{'verify:install':'node --version','build:app':'node --version'}}));
  const app=terminal(t,program,cwd,env,'en');
  const home=await app.see(/Files only/);
  assert.match(home,/completed Codex tasks/);
  const visible=await app.screen();
  assert.match(visible,/Files only/);
  assert.match(visible,/completed Codex tasks/);
  assert.doesNotMatch(home,/Last diagnosis|Demo/);
  assert.ok(!existsSync(env.WOMBAT_DATA_HOME));
  app.press('1');
  const summary=await app.see(/Completed tasks 1/);
  const id=summary.match(/D[a-f0-9]{10}/)?.[0];
  assert.ok(id);
  app.press('l');
  const page=await app.see(/Enter Open/);
  const second=page.split('\n').find(line=>/^\s*2\s+/.test(line))!;
  const script=second.match(/verify:installation|build:application/)?.[0];
  assert.ok(script,second);
  app.press('2');
  await app.see(new RegExp(script));
  app.press('d');
  await app.see(/Offline report saved/);
  const files=Array.from(requireFiles(env.WOMBAT_DATA_HOME));
  assert.equal(files.length,1);
  const html=readFileSync(files[0],'utf8');
  assert.ok(html.includes('Selected finding'));
  const reopened=spawnSync(process.execPath,[program,'diagnose','issues',id,'--json'],{cwd,env,encoding:'utf8',timeout:10000});
  const frozen=JSON.parse(reopened.stdout).data;
  assert.equal(frozen.history.tasks.length,1);
  assert.equal(frozen.history.tasks[0].outcome,'completed');
  assert.ok(html.includes('issue-'+frozen.issues[1].id));
  assert.ok(html.includes(frozen.diagnosisId));
  assert.equal(frozen.analysis.sessions,0);
  assert.equal(existsSync(join(env.HOME,'started')),false);
  app.press('\x1b');
  await app.see(new RegExp(script));
  app.press('q');
  await app.see(/Last diagnosis/);
  app.press('v');
  await app.see(/Saved diagnosis/);
  assert.doesNotMatch(app.plain(),/Draft and test/);
  assert.match(readFileSync(source,'utf8'),/verify:installation/);
});

function requireFiles(root:string){
  return globSync('workspaces/*/reports/*.html',{cwd:root}).map(name=>join(root,name));
}

test('interactive file-only fixes are previewed locally, rechecked and applied only after review',async t=>{
  const {cwd,program,env}=fixture(t);
  mkdirSync(join(cwd,'.git'));
  const path=join(cwd,'AGENTS.md');
  const before='Run `pnpm run verify:installation`.\n';
  writeFileSync(path,before);
  writeFileSync(join(cwd,'package.json'),'{"scripts":{"verify:install":"node --version"}}');
  const app=terminal(t,program,cwd,env,'zh');
  await app.see(/只检查文件/);
  app.press('s');
  await app.see(/模型会话上限 0/);
  assert.match(app.plain(),/未读历史/);
  app.press('p');
  await app.see(/\+Run .pnpm run verify:install./);
  assert.equal(readFileSync(path,'utf8'),before);
  app.press('y');
  await app.see(/确认应用/);
  assert.match(app.plain(),/规则复查通过/);
  assert.equal(readFileSync(path,'utf8'),before);
  app.press('a');
  await app.see(/U[a-f0-9]{10}/);
  assert.equal(readFileSync(path,'utf8'),before.replace('installation','install'));
  assert.equal(existsSync(join(env.HOME,'started')),false);
});

test('interactive home switches locale and project without reusing a diagnosis or reading history',async t=>{
  const {program,env,cwd}=fixture(t);
  const other=join(env.HOME,'other');
  mkdirSync(other);
  const app=terminal(t,program,cwd,env,'zh',48,20);
  await app.see(/输入项目目录/);
  app.press('.');await app.see(/> \./);
  app.press('\r');await app.see(/只检查文件/);
  app.press('s');await app.see(/未读历史/);
  app.press('q');await app.see(/上次诊断/);
  app.press('p');await app.see(/输入项目目录/);
  app.press('../other');await app.see(/other/);
  app.press('\r');await app.see(/只检查文件/);
  assert.doesNotMatch(app.plain(),/上次诊断/);
  app.press('e');await app.see(/Files only/);
  assert.match(app.plain(),/other/);
  assert.doesNotMatch(app.plain(),/Last diagnosis/);
  assert.equal(existsSync(join(env.HOME,'started')),false);
});

test('when scope cannot fit, history stays unavailable and direct help stays noninteractive',async t=>{
  const {cwd,program,env}=fixture(t);
  mkdirSync(join(cwd,'.git'));
  const nested=join(cwd,'long-directory-'.repeat(12));
  mkdirSync(nested);
  const app=terminal(t,program,nested,env,'en',41,16);
  await app.see(/Enlarge the terminal/);
  app.press('1');
  await app.see(/Esc Back/);
  app.press('e');
  await app.see(/放大窗口/);
  assert.equal(existsSync(env.WOMBAT_DATA_HOME),false);
  const help=terminal(t,program,cwd,env,'en',80,25,['--help','--json']);
  assert.equal((await help.closed)[0],0);
  assert.ok(JSON.parse(help.plain()).help);
});

test('interactive snapshots include every frozen page before and after opening the list',async t=>{
  const {cwd,program,env}=fixture(t);
  mkdirSync(join(cwd,'.git'));
  const source=join(cwd,'AGENTS.md');
  const scripts=Array.from({length:8},(_,i)=>'product-missing-'+(i+1));
  writeFileSync(source,scripts.map(name=>'Run `pnpm run '+name+'`.').join('\n'));
  writeFileSync(join(cwd,'package.json'),'{"scripts":{}}');
  const app=terminal(t,program,cwd,env,'en');
  await app.see(/Files only/);
  app.press('s');await app.see(/Findings 8/);
  writeFileSync(source,'Changed after diagnosis.');
  async function save(){
    app.press('d');await app.see(/Offline report saved/);
    const files=Array.from(requireFiles(env.WOMBAT_DATA_HOME));
    return files.map(f=>readFileSync(f,'utf8').replace(/\d{4}-\d\d-\d\d \d\d:\d\d UTC/g,'TIME'));
  }
  const [html]=await save();
  for (const script of scripts)assert.ok(html.includes(script));
  assert.doesNotMatch(html,/Showing the first|Changed after diagnosis/);
  app.press('\x1b');await app.see(/Findings 8/);
  app.press('l');const list=await app.see(/Enter Open/);
  assert.ok((await save()).every(x=>x===html));
  app.press('\x1b');await app.see(/Enter Open/);
  const script=list.match(/\n\s*6 .*?(product-missing-\d+)/)?.[1];
  assert.ok(script);
  app.press('6');await app.see(new RegExp(script));
  const another=(await save()).find(x=>x!==html);
  assert.ok(another&&another.split('Selected finding')[1]?.split('</section>')[0]?.includes(script));
  assert.equal(existsSync(join(env.HOME,'started')),false);
});

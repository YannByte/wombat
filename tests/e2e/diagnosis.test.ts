import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {tmpdir} from 'node:os';

test('diagnosis scopes, saved evidence, preview, handoff and expiry',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-diagnosis-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const project=path.join(root,'project A'),home=path.join(root,'agent'),other=path.join(root,'other');
  const sessions=path.join(home,'sessions');
  for(const dir of [project,other,sessions])mkdirSync(dir,{recursive:true});
  const data=path.join(root,'data');
  const run=(args:string[],exit=0,extra={},cwd=project)=>{
    const child=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),...args,'--json'],{cwd,
      env:{...process.env,WOMBAT_DATA_HOME:data,CODEX_HOME:home,WOMBAT_ALLOWED_EFFECTS:'read,asset',...extra},
      timeout:15000,encoding:'utf8'});
    assert.ifError(child.error);
    assert.equal(child.status,exit,child.stdout.slice(0,1500)+child.stderr);
    return JSON.parse(child.stdout);
  };
  const diagnose=(...args:string[])=>run(['diagnose',...args]).data;
  writeFileSync(path.join(project,'AGENTS.md'),'Verify changes.\n');
  const args=['--agent','codex','--rule','workflow.entry'];
  for(const cmd of ['','issues','show','draft','findings','recheck'])
    assert.ok(diagnoseHelp(cmd));
  function diagnoseHelp(cmd:string){return run(['diagnose',...cmd?[cmd]:[],'--help']).help;}
  assert.ok(!readdirSync(root).includes('data'));
  const preview=[...args,'--source-ref','unread.jsonl','--model','fixture','--dry-run'];
  assert.equal(diagnose(...preview).maxSessions,1);
  assert.equal(diagnose(...preview,'--sessions','200').maxSessions,100);
  assert.equal(diagnose(...preview,'--sessions','7').maxSessions,7);
  assert.equal(run(['diagnose',...args,'--history','999999999d','--dry-run'],1).error.code,'INVALID_ARGUMENT');
  assert.ok(!readdirSync(root).includes('data'));
  const base=diagnose(...args);
  assert.equal(base.history.status,'not_requested');
  assert.equal(base.analysis.sessions,0);
  assert.equal(diagnose(...args,'--history','30d').history.status,'empty');
  const missing=run(['diagnose',...args,'--history','30d'],0,{CODEX_HOME:other}).data;
  assert.equal(missing.history.status,'unavailable');
  assert.equal(missing.partial,true);
  for(const legacy of ['check','recheck','findings'])run([legacy],1);
  const stamp=new Date(Date.now()-60000).toISOString();
  function record(id:string,cwd=project,active=false,failed=true,trial=false){
    const rows:object[]=[{type:'session_meta',payload:{id,cwd,trial_id:trial?'trial':undefined}},
      {type:'event_msg',payload:{type:'task_started',turn_id:id}},
      {type:'event_msg',payload:{type:'user_message',message:'Run tests PRIVATE-KEY FORGED'}}];
    for(const cmd of failed?['npm test','pnpm test']:['npm test']){
      const call_id=cmd;
      rows.push({type:'response_item',payload:{type:'function_call',call_id,name:'exec_command',arguments:JSON.stringify({cmd})}},
        {type:'event_msg',payload:{type:'exec_command_end',call_id,exit_code:failed&&cmd==='npm test'?1:0}});
    }
    if(!active)rows.push({type:'event_msg',timestamp:stamp,payload:{type:'task_complete',turn_id:id}});
    const body=rows.map(r=>JSON.stringify(r)).join('\n');
    writeFileSync(path.join(sessions,id+'.jsonl'),body);
    return body;
  }
  const body=record('first');
  writeFileSync(path.join(sessions,'copy.jsonl'),body);
  record('second',project,false,false);record('other',other);record('active',project,true);record('trial',project,false,true,true);
  const window=diagnose(...args,'--history','1d');
  assert.deepEqual(window.check.findings,base.check.findings);
  assert.equal(window.history.completed,2);
  assert.equal(window.history.tasks[0].description,'Run tests PRIVATE-KEY FORGED');
  assert.equal(window.affectedTasks,1);
  assert.equal(window.issues[0].comparable,2);
  const unknown=record('unknown',project,false,false).replace('"exit_code":0','"output":"No completion"');
  writeFileSync(path.join(sessions,'unknown.jsonl'),unknown);
  for(const lang of ['zh','en']){
    const result=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),'--lang',lang,'diagnose',...args,'--source-ref','unknown.jsonl'],{
      cwd:project,env:{...process.env,WOMBAT_DATA_HOME:data,CODEX_HOME:home,WOMBAT_ALLOWED_EFFECTS:'read,asset'},
      timeout:15000,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,lang==='zh'?/静态检查未发现问题。历史调用结果已确认 0\/1/:/Static checks found no issues.*0\/1/);
  }
  const selected=diagnose(...args,'--source-ref','first.jsonl','--source-ref','first.jsonl');
  assert.equal(selected.history.completed,1);
  assert.equal(selected.issues[0].retries,1);
  const id=selected.diagnosisId,ref=id+':'+selected.issues[0].id;
  assert.equal(diagnose('issues',id).issues[0].id,selected.issues[0].id);
  const outside=run(['diagnose','recheck',ref,'--project',project],1,{},other);
  assert.equal(outside.error.code,'HISTORY_REQUIRED');
  assert.ok(outside.next.length);
  for(const hint of outside.next){
    assert.match(hint,/--agent codex/);
    assert.ok(hint.includes("--project '"+project+"'"));
  }
  const missingGoal=body.split('\n').slice(1).filter(row=>!row.includes('user_message')).join('\n').replaceAll('first','no-goal');
  writeFileSync(path.join(sessions,'mixed.jsonl'),body+'\n'+missingGoal);
  const mixed=diagnose(...args,'--source-ref','mixed.jsonl','--source-ref','mixed.jsonl');
  assert.equal(mixed.history.completed,1);
  assert.deepEqual(mixed.history.excluded,[{reason:'GOAL_UNKNOWN',count:1}]);
  assert.equal(mixed.history.status,'partial');
  for(const file of ['three','four','five'])record(file);
  const many=diagnose(...args,...['first','three','four','five'].flatMap(name=>['--source-ref',name+'.jsonl']));
  const manyRef=many.diagnosisId+':'+many.issues[0].id;
  const examples=diagnose('show',manyRef);
  assert.equal(examples.details.length,3);
  assert.equal(diagnose('show',manyRef,'--cursor',examples.cursor).details.length,1);
  assert.ok(run(['diagnose','draft',ref]).next.some((hint:string)=>hint.includes('--from-issue '+ref)));
  const show=diagnose('show',ref);
  assert.equal(show.details[0].recovery.length,1);
  assert.equal(run(['diagnose','show',ref,'--cursor','1.foreign'],1).error.code,'INVALID_ARGUMENT');
  assert.equal(run(['diagnose',...args,'--source-ref','first.jsonl','--source-ref','first.jsonl#1'],1).error.code,'INVALID_ARGUMENT');
  assert.equal(show.details[0].mechanism,undefined);
  assert.equal(diagnose('draft',ref).draft.verified,false);
  assert.equal(diagnose('recheck',id).previousCheckId,selected.checkId);
  const behavior=run(['diagnose','recheck',ref],1);
  assert.equal(behavior.error.code,'HISTORY_REQUIRED');
  assert.match(behavior.next[0],/--history/);
  assert.equal(run(['diagnose','show',ref,'--project',other],1).error.code,'CHECK_NOT_FOUND');
  for(const flags of [['--history','0d'],['--history','1d','--source-ref','first.jsonl'],['--source-ref','other.jsonl'],['--sessions','2']])
    assert.equal(run(['diagnose',...args,...flags],1).error.code,'INVALID_ARGUMENT');
  assert.equal(run(['diagnose',...args,'--model','x','--history','1d'],1).error.code,'POLICY_DENIED');
  const improve=['improve','Verify tests','AGENTS.md','--save-plan','--agent','codex','--from-issue',ref];
  assert.equal(run([...improve,'--mode','quick'],1).error.code,'INVALID_ARGUMENT');
  assert.equal(run([...improve,'--mode','suggest','--from',ref],1).error.code,'INVALID_ARGUMENT');
  const proposal=run([...improve,'--mode','suggest']);
  assert.equal(proposal.data.verification.status,'unverified');
  const waiting=run([proposal.next.action,...proposal.next.arguments]);
  assert.equal(waiting.status,'waiting');
  const packet=JSON.parse(readFileSync(waiting.data.handoff.inputPath,'utf8'));
  const {operators,evidence}=packet.data;
  assert.equal(operators.issue,'issue/'+id+'/'+selected.issues[0].id);
  assert.ok(evidence.some((item:{id:string})=>item.id===operators.issue));
  assert.ok(operators.selected.some((op:{id:string})=>op.id==='prompt'));
  assert.ok(operators.excluded.some((op:{id:string})=>op.id==='parser'));
  const refFile=evidence.find((item:{id:string})=>item.id===operators.issue).observation;
  const index=JSON.parse(readFileSync(path.resolve(path.dirname(waiting.data.handoff.inputPath),refFile),'utf8'));
  const issue=index.evidence.find((item:{id:string})=>item.id===operators.issue);
  assert.equal(JSON.parse(issue.observation).description,'Run tests PRIVATE-KEY FORGED');
  assert.equal(readFileSync(path.join(sessions,'first.jsonl'),'utf8'),body);
  writeFileSync(path.join(sessions,'first.jsonl'),body.replace('Run tests','Changed tests'));
  assert.deepEqual(diagnose('show',ref),show);
  assert.ok(diagnose('draft',ref).draft.missing.includes('SOURCE_UNAVAILABLE'));
  assert.equal(run([...improve,'--mode','suggest'],1).data.code,'CHECK_CONFLICT');
  assert.deepEqual(readdirSync(project),['AGENTS.md']);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'Verify changes.\n');
  writeFileSync(path.join(project,'AGENTS.md'),Array.from({length:8},(_,i)=>'Run `pnpm run missing'+i+'`.').join('\n'));
  writeFileSync(path.join(project,'package.json'),'{"scripts":{}}');
  const page=diagnose(...args);
  assert.equal(page.returned,3);
  assert.ok(page.cursor);
  const rest=diagnose('issues',page.diagnosisId,'--cursor',page.cursor);
  assert.equal(rest.returned+3,page.total);
  assert.equal(run(['diagnose','issues',id,'--cursor',page.cursor],1).error.code,'INVALID_ARGUMENT');
  const staticRef=page.diagnosisId+':'+page.issues[0].id;
  assert.equal(diagnose('recheck',staticRef).findings.length,1);
  assert.equal(diagnose('show',staticRef).check.checkId,page.checkId);
  const draft=run(['diagnose','draft',staticRef],1);
  assert.equal(draft.error.code,'BEHAVIOR_REQUIRED');
  assert.match(draft.next[0],/^wombat view /);
  writeFileSync(path.join(project,'AGENTS.md'),'Run `pnpm run verify:installation`.\n');
  writeFileSync(path.join(project,'package.json'),'{"scripts":{"verify:install":"echo ok"}}');
  const broken=diagnose(...args);
  assert.deepEqual(broken.issues[0].fact,{state:'missing',target:'package',name:'verify:installation'});
  for (const lang of ['zh','en']) {
    for (const cmd of [args,['issues',broken.diagnosisId],['show',broken.diagnosisId+':'+broken.issues[0].id],
      ['recheck','--check-id',broken.checkId],['findings','--check-id',broken.checkId]]) {
      const result=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),'--lang',lang,'diagnose',...cmd],{
        cwd:project,env:{...process.env,WOMBAT_DATA_HOME:data,CODEX_HOME:home,WOMBAT_ALLOWED_EFFECTS:'read'},
        timeout:15000,encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      assert.match(result.stdout,lang==='zh'?/没有定义脚本“verify:installation”/:/Package script "verify:installation" is absent/);
      if(lang==='zh')assert.doesNotMatch(result.stdout,/Package script/);
    }
  }
  const repair=run(['diagnose','draft',broken.diagnosisId+':'+broken.issues[0].id],1);
  const review=run(['diagnose',...args,'--project',project],0,{},other);
  assert.deepEqual(review.data.issues[0].next,review.next.slice(0,2));
  const proposalResult=run(['improve','--from',broken.checkId+':'+broken.issues[0].findingId,'--project',project],0,{},other);
  const commands=proposalResult.summary.split('\n').filter((line:string)=>line.startsWith('wombat '));
  assert.equal(commands.length,3);
  for(const line of commands)assert.ok(line.endsWith("--project '"+project+"'"),line);
  assert.equal(repair.next[0],'wombat improve --from '+broken.checkId+':'+broken.issues[0].findingId);
  writeFileSync(path.join(project,'CLAUDE.md'),Array.from({length:100},(_,i)=>'Run `pnpm run missing'+i+'`.').join('\n'));
  const first=run(['diagnose','--agent','claude-code','--rule','workflow.entry']);
  assert.ok(first.data.cursor);
  for(const page of [first,...[[],['--cursor',first.data.cursor]].map(flags=>
    run(['diagnose','issues',first.data.diagnosisId,...flags]))]){
    for(const issue of page.data.issues){
      assert.equal(issue.location.source,'CLAUDE.md');
      assert.equal(issue.location.line,Number(issue.title.match(/missing(\d+)/)[1])+1);
    }
    assert.deepEqual(page.data.scope,[{agent:'claude-code',window:false}]);
    assert.deepEqual(page.next.filter((s:string)=>s.includes('--agent')),['wombat diagnose --agent claude-code --source-ref REF']);
  }
});

test('CLI binds short references to the diagnosis, reviewed change and receipt',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-short-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const project=path.join(root,'project'),other=path.join(root,'other');
  mkdirSync(project);
  mkdirSync(other);
  const file=path.join(project,'AGENTS.md');
  const before='# Release\n\n1. Run `pnpm run verify:installation`.\n';
  writeFileSync(file,before);
  writeFileSync(path.join(project,'package.json'),JSON.stringify({scripts:{'verify:install':'echo ok'}}));
  const run=(args:string[],exit=0,cwd=project)=>{
    const child=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),...args,'--json'],{cwd,
      env:{...process.env,CODEX_HOME:path.join(root,'agent'),WOMBAT_DATA_HOME:path.join(root,'data'),WOMBAT_ALLOWED_EFFECTS:'read,asset,write'},
      timeout:15000,encoding:'utf8'});
    assert.ifError(child.error);
    assert.equal(child.status,exit,child.stdout.slice(0,1500)+child.stderr);
    return JSON.parse(child.stdout);
  };
  const args=['diagnose','--agent','codex','--rule','workflow.entry'];
  assert.equal(run([...args,'--dry-run']).data.maxSessions,0);
  assert.ok(!readdirSync(root).includes('data'));
  const diagnosis=run(args);
  const [id,issue]=diagnosis.references;
  assert.equal(issue,id+':1');
  assert.equal(run(['diagnose','issues',id]).references[1],issue);
  run(['diagnose','issues',id],1,other);
  assert.equal(run(['improve','--from',issue,'--dry-run']).data.maxSessions,0);
  const change=run(['improve','--from',issue]).references.find((r:string)=>r.startsWith('C'));
  assert.match(change,/^C[a-f0-9]{10}$/);
  run(['apply',change],1,other);
  run(['apply',change,'--revision','invalid'],1);
  const preview=run(['apply',change,'--dry-run']);
  assert.match(preview.data.diff,/verify:install/);
  assert.equal(readFileSync(file,'utf8'),before);
  const [receipt]=run(['apply',change]).references;
  assert.match(receipt,/^U[a-f0-9]{10}$/);
  assert.equal(run([...args,'--receipt',receipt],1).error.code,'INVALID_ARGUMENT');
  mkdirSync(path.join(root,'agent','sessions'),{recursive:true});
  const follow=run([...args,'--receipt',receipt,'--history','1d']).data;
  assert.equal(follow.behavior.followUp.status,'no_tasks');
  assert.ok(follow.behavior.followUp.appliedAt);
  assert.equal(follow.analysis.sessions,0);
  assert.deepEqual(run(['diagnose','issues',follow.diagnosisId]).data.behavior,follow.behavior);
  const after=readFileSync(file,'utf8');
  assert.notEqual(after,before);
  run(['undo',receipt,'--dry-run']);
  assert.equal(readFileSync(file,'utf8'),after);
  writeFileSync(file,after+'extra\n');
  run(['undo',receipt],1);
  assert.equal(readFileSync(file,'utf8'),after+'extra\n');
  writeFileSync(file,after);
  run(['undo',receipt]);
  assert.equal(readFileSync(file,'utf8'),before);
  run(['apply',change],1);
});

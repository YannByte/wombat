import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {tmpdir} from 'node:os';

test('diagnosis scopes, saved evidence, preview, handoff and expiry',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-diagnosis-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const project=path.join(root,'project'),home=path.join(root,'agent'),other=path.join(root,'other');
  const sessions=path.join(home,'sessions');
  for(const dir of [project,other,sessions])mkdirSync(dir,{recursive:true});
  const data=path.join(root,'data');
  const run=(args:string[],exit=0,extra={})=>{
    const child=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),...args,'--json'],{cwd:project,
      env:{...process.env,WOMBAT_DATA_HOME:data,CODEX_HOME:home,WOMBAT_ALLOWED_EFFECTS:'read,asset',...extra},
      timeout:15000,encoding:'utf8'});
    assert.ifError(child.error);
    assert.equal(child.status,exit,child.stdout.slice(0,1500)+child.stderr);
    assert.doesNotMatch(child.stdout,/PRIVATE-KEY|FORGED/);
    return JSON.parse(child.stdout);
  };
  const diagnose=(...args:string[])=>run(['diagnose',...args]).data;
  writeFileSync(path.join(project,'AGENTS.md'),'Verify changes.\n');
  const args=['--agent','codex','--rule','workflow.entry'];
  for(const cmd of ['','issues','show','draft','findings','recheck'])
    assert.ok(diagnoseHelp(cmd));
  function diagnoseHelp(cmd:string){return run(['diagnose',...cmd?[cmd]:[],'--help']).help;}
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
  assert.equal(window.affectedTasks,1);
  assert.equal(window.issues[0].comparable,2);
  const selected=diagnose(...args,'--source-ref','first.jsonl','--source-ref','first.jsonl');
  assert.equal(selected.history.completed,1);
  assert.equal(selected.issues[0].retries,1);
  const id=selected.diagnosisId,ref=id+':'+selected.issues[0].id;
  assert.equal(diagnose('issues',id).issues[0].id,selected.issues[0].id);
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
  const improve=['improve','Verify tests','AGENTS.md','--executor-agent','codex','--from-issue',ref];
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
  assert.doesNotMatch(JSON.stringify(packet),/PRIVATE-KEY|FORGED/);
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
});

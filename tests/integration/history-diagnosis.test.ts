import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {buildNativeProgram} from '../../scripts/build-codex-plugin.js';

function fixture(t:TestContext){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'diagnosis-history-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cwd=join(root,'project'),dir=join(root,'sessions'),program=join(root,'native.mjs');
  mkdirSync(cwd);mkdirSync(dir);
  writeFileSync(join(cwd,'package.json'),'{"scripts":{"test":"node --test"}}');
  const bin=join(root,'unexpected.cjs'),marker=join(root,'started');
  writeFileSync(bin,"require('node:fs').writeFileSync("+JSON.stringify(marker)+",'started');process.exit(1)");
  const env={...process.env,HOME:root,CODEX_HOME:root,WOMBAT_DATA_HOME:join(root,'data'),WOMBAT_CODEX_BIN:bin};
  function run(verb:string,body:object,error?:string){
    const child=spawnSync(process.execPath,[program,'diagnosis',verb,'--stdin'],{
      cwd,env,timeout:15000,input:JSON.stringify(body),encoding:'utf8'});
    assert.ifError(child.error);
    assert.doesNotMatch(child.stdout,/PRIVATE_MARKER/);
    assert.equal(child.status,error?1:0,child.stdout.slice(0,500)+child.stderr);
    const output=JSON.parse(child.stdout);
    assert.equal(output.error?.code,error);
    assert.equal(existsSync(marker),false);
    return output.data;
  }
  const msg=(type:string,data:object={})=>({type:'event_msg',timestamp:new Date(1000).toISOString(),payload:{type,...data}});
  function record(id:string,goal:string,actions:object[]){
    const rows=[{type:'session_meta',payload:{id,cwd,cli_version:'fixture'}},msg('task_started',{turn_id:id}),
      msg('user_message',{message:goal}),...actions,msg('task_complete',{turn_id:id})];
    writeFileSync(join(dir,id+'.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
    return id+'.jsonl';
  }
  const call=(call_id:string,cmd:string,output:unknown)=>[
    {type:'response_item',payload:{type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd,workdir:cwd}),call_id}},
    {type:'response_item',payload:{type:'function_call_output',call_id,output}}];
  const history=(...sourceRefs:string[])=>run('history',{authorize:'history.read',sourceRefs,rules:['workflow.entry']});
  return {run,record,msg,call,history,cwd,program,dir};
}

test('Codex direct and delegated calls have identical coverage and recovery with single and multipart receipts',async t=>{
  const {msg,history,cwd,program,dir}=fixture(t);
  await buildNativeProgram(program);
  for(const wrapped of [false,true])for(const parts of [false,true]){
    const id=String(wrapped)+'-'+parts;
    const rows:object[]=[{type:'session_meta',payload:{id,cwd}}];
    for(let n=0;n<100;n++){
      const turn_id='test-'+n;
      rows.push(msg('task_started',{turn_id}),msg('user_message',{message:'Run npm test'}));
      for(const exit_code of n%5?[0]:[1,0]){
        const call_id=turn_id+'-'+exit_code;
        const args=JSON.stringify({cmd:'npm test'});
        const data=JSON.stringify({chunk_id:'test',exit_code,output:exit_code?'Error: fixture':'ok'});
        rows.push({type:'response_item',payload:wrapped?
          {type:'custom_tool_call',call_id,name:'exec',input:'text(await tools.exec_command('+args+'))'}:
          {type:'function_call',call_id,name:'exec_command',arguments:args}},
          {type:'response_item',payload:{type:wrapped?'custom_tool_call_output':'function_call_output',call_id,
            output:parts?[{type:'input_text',text:'Script completed'},{type:'input_text',text:data}]:data}});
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
  }
});

test('Native skips unusable evidence before binding and preserves inner failures without leaking output',async t=>{
  const {run,record,call,history,program}=fixture(t);
  await buildNativeProgram(program);
  // A complete turn also has a start, a goal and an end. Exercise 809 steps in 22 synthetic turns.
  const sourceRefs=Array.from({length:22},(_,i)=>record('empty'+i,'Investigate',
    Array.from({length:i<17?34:33},(_,j)=>call('call'+j,'tool','unknown')).flat()));
  const empty=run('analyze',{authorize:'diagnosis.analyze',authorizeAgentCli:'agent-cli',authorizeTransfer:'experiment.materials',authorizeHistory:'history.read',sourceRefs,model:'fixture',maxSessions:22});
  assert.equal(empty.history.tasks.reduce((sum:number,t:{steps:number})=>sum+t.steps,0),809);
  assert.equal(empty.analysis.sessions,0);
  assert.equal(empty.analysis.attempts.length,0);
  assert.equal(empty.analysis.skipped.length,22);
  assert.equal(empty.analysis.status,'partial');
  const skipped=run('prepare',{diagnosisId:empty.diagnosisId,execution:empty.history.tasks[0].execution,authorize:'history.read'});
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
  const task={authorize:'history.read',diagnosisId:d.diagnosisId,execution:detail.execution};
  const {handoff}=run('prepare',task);
  const input=readFileSync(handoff.inputPath,'utf8');
  assert.match(input,/missing package/i);
  assert.match(input,/"importer":"Skill"/);
  assert.doesNotMatch(input,/PRIVATE_MARKER|test.mjs|diagnosis-history-/);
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
  await buildNativeProgram(program);
  const failures=(id:string)=>call('a','task start '+id,{exit_code:1,stderr:'Error: active task in review PRIVATE_MARKER',duration_ms:50});
  const inspect=call('b','task show',{exit_code:0,output:'review'});
  const a=record('a','Implement search',[...failures('foo'),...inspect,
    ...call('c','task start foo',{exit_code:0}),msg('token_count',{info:{last_token_usage:{total_tokens:32}}})]);
  const b=record('b','Update docs',[...failures('bar'),...inspect]);
  const report=history(a,b,a);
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

test('A checked fresh subagent reply publishes a queryable report and preserves the original',async t=>{
  const {record,call,history,run,msg,program,cwd}=fixture(t);
  await buildNativeProgram(program);
  const [request]=call('a','npm test','');
  const lifecycle=(key:string)=>record(key,'Run tests',[request,msg('exec_command_begin',{call_id:'a',cwd,command:['sh','-c','npm test']}),
    msg('exec_command_end',{call_id:'a',exit_code:1,stdout:'> example@1.0.0 test\n> exit 1\n'})]);
  const d=history(lifecycle('one'),lifecycle('two'));
  const issueId=d.issues.find((i:{affected:number})=>i.affected).id;
  const mechanism='No verification runs before the script exits';
  const submit=(execution:string)=>{
    const task={authorize:'history.read',diagnosisId:d.diagnosisId,execution};
    const {role,handoffId,inputSha256,contractSha256,evidence,inputPath}=run('prepare',task).handoff;
    const {id}=JSON.parse(readFileSync(inputPath,'utf8')).data.anchors[0];
    const reply={role,handoffId,inputSha256,contractSha256,evidence:[evidence[0]],actor:'subagent',inheritance:'fresh',delegation:'authorized',gaps:[],
      result:{diagnoses:[{failure_manifestation:'Tests failed',evidence:[id],candidate_responsible_steps:[id],responsible_steps:[id],
        failure_reason:'No tests executed',agent_design_issue:mechanism,affected_component:id,defect_class:'verification',
        implicated_harness_layers:['V'],counterevidence:[],severity:'medium',confidence:'high',gaps:[]}],gaps:[]}};
    const result=run('submit',{...task,reply});
    assert.equal(result.review.details[0].mechanism,mechanism);
    assert.notEqual(result.diagnosisId,d.diagnosisId);
    assert.equal(run('submit',{...task,reply}).diagnosisId,result.diagnosisId);
    return result;
  };
  const [first,second]=d.history.tasks.map((t:{execution:string})=>submit(t.execution));
  const get=(diagnosisId:string)=>run('show',{diagnosisId,issueId});
  const count=(diagnosisId:string)=>get(diagnosisId).details.filter((x:{mechanism:string})=>x.mechanism===mechanism).length;
  assert.equal(count(first.diagnosisId),1);
  assert.ok(get(first.diagnosisId).details.some((d:{interpretation:string})=>d.interpretation==='Tests failed'));
  assert.equal(count(second.diagnosisId),2);
  const group={authorize:'history.read',diagnosisId:d.diagnosisId,execution:d.history.tasks[0].execution,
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

test('Native screens then records a fresh subagent hypothesis for successful operations only',async t=>{
  const {record,call,history,run,program}=fixture(t);
  await buildNativeProgram(program);
  const source=(id:string)=>record(id,'Run tests',[...call('a','npm test',{exit_code:0,output:'PRIVATE_MARKER'}),
    ...call('b','npm test',{exit_code:0})]);
  const original=history(source('check'),source('other'));
  assert.equal(original.affectedTasks,0);
  const [a,b]=original.history.tasks;
  const task={authorize:'history.read',diagnosisId:original.diagnosisId,execution:a.execution};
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
  assert.doesNotMatch(bytes,/PRIVATE_MARKER/);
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

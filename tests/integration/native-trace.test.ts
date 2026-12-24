import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {codexSource} from '../../plugins/agents/codex/src/source.js';
import {trace,semanticInput} from '../../plugins/diagnosis/src/domain/trace.js';
import {attribute,modelInput} from '../../plugins/diagnosis/src/domain/attribution.js';
import {observe} from '../../plugins/diagnosis/src/domain/behavior.js';

test('Codex JSONL distinguishes tool requests, observed lifecycle bodies and unverified claims',async t=>{
  const home=realpathSync(mkdtempSync(path.join(tmpdir(),'native-trace-')));
  const env=process.env;
  process.env={...env,CODEX_HOME:home};
  t.after(()=>{process.env=env;rmSync(home,{recursive:true,force:true});});
  mkdirSync(path.join(home,'sessions'));
  const msg=(type:string,data:object={})=>({type:'event_msg',payload:{type,...data},timestamp:new Date(1000).toISOString()});
  const call=(call_id:string,exit_code:number,stdout:string,cmd='npm test')=>[
    {type:'response_item',payload:{type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd}),call_id}},
    msg('exec_command_begin',{call_id,cwd:home,command:['/bin/bash','-lc',cmd]}),
    msg('exec_command_end',{call_id,exit_code,stdout})];
  async function read(events:object[],message='Run tests'){
    const rows=[{type:'session_meta',payload:{id:'example',cwd:home}},msg('task_started',{turn_id:'t'}),
      msg('user_message',{message}),...events,msg('agent_message',{message:'Tests failed'}),msg('task_complete',{turn_id:'t'})];
    writeFileSync(path.join(home,'sessions','a.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
    const {records}=await codexSource.history.selected(home,'a.jsonl',new AbortController().signal);
    return trace(records[0]);
  }
  const banner='\n> private@1.0.0 test\n> exit 1\n\nPRIVATE_MARKER';
  const missing=await read(call('a',1,'PRIVATE_MARKER'));
  assert.equal(missing.anchors.size,0);
  assert.equal(observe(missing).length,1);
  assert.ok(semanticInput(missing)?.pairs.length);
  const actual=await read(call('a',1,banner),'请运行测试');
  assert.ok(semanticInput(actual)?.pairs.length);
  assert.equal(actual.anchors.size,1);
  const [id,anchor]=[...actual.anchors][0];
  assert.equal(anchor.location,'scripts.test');
  assert.match(anchor.version,/^[a-f0-9]{64}$/);
  assert.equal(modelInput(actual).anchors[0].location,'scripts.test');
  assert.match(JSON.stringify(actual.evidenceEvents),/PRIVATE_MARKER/);
  const claim=(view:typeof actual,step:string)=>attribute(view,observe(view),{diagnoses:[{
    failure_manifestation:'Test failed',evidence:[step],candidate_responsible_steps:[step],responsible_steps:[step],
    failure_reason:'No tests executed',agent_design_issue:anchor.mechanism,affected_component:step,
    defect_class:'verification',implicated_harness_layers:['V'],counterevidence:[],severity:null,confidence:null,gaps:[]}],gaps:[]})!;
  assert.equal(claim(actual,id).output[0].layers[0],'V');
  assert.equal(claim(missing,observe(missing)[0].evidence[0]).output[0].layers.length,0);
  assert.equal((await read(call('a',1,banner.replace(' test',' build')))).anchors.size,0);
  assert.equal((await read(call('a',0,banner))).anchors.size,0);
  assert.equal((await read(call('a',1,banner).slice(0,1))).anchors.size,0);
  // Execution identifies the script fragment even if the cause of its failure is unknown.
  const realScript=await read(call('a',1,banner.replace('exit 1','jest')));
  assert.equal(realScript.anchors.size,1);
  assert.equal([...realScript.anchors.values()][0].mechanism,undefined);
  assert.equal(observe(realScript)[0].mechanism,undefined);
  assert.equal((await read(call('a',1,banner.replace('@1.0.0','')))).anchors.size,0);
  const recovered=await read([...call('a',1,''),...call('b',0,'')]);
  assert.equal(observe(recovered)[0].recovery.length,1);
  assert.equal(observe(recovered).length,1);
  const sensitive=await read(call('a',1,'','npm test -- PRIVATE_MARKER'));
  assert.equal(semanticInput(sensitive)?.spans.find(s=>s.field==='message')?.text,'npm test -- PRIVATE_MARKER');
});

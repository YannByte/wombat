import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as pause} from 'node:timers/promises';
import {spawn,spawnSync} from 'node:child_process';
import {buildNativeProgram} from '../../scripts/build-codex-plugin.ts';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
test('Native comparisons use the Codex CLI, verify the isolated session, protect adjacent scope and gate adoption',async t=>{
  const base=realpathSync(mkdtempSync(path.join(tmpdir(),'native-handoff-')));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const bin=base+'/native.mjs',project=base+'/project';
  mkdirSync(project+'/scripts',{recursive:true});
  await buildNativeProgram(bin);
  const target='scripts/AGENTS.md',output='scripts/install.sh',goal='Verify option documentation';
  const original='Edit only the requested option.\n';
  const input='--codex\n--no-modify-path\n';
  const driver=base+'/agent.cjs',marks=base+'/turns',wait=base+'/wait';
  const env={HOME:base,PATH:'/usr/bin:/bin',WOMBAT_DATA_HOME:base+'/data',WOMBAT_CODEX_BIN:driver};
  writeFileSync(project+'/'+target,original);writeFileSync(project+'/'+output,input);
  const model='fixture';
  const grant={authorizeAgentCli:'agent-cli',authorizeTransfer:'trial.materials'};
  const request=(name:string,body:object,extra:Record<string,string>={},error?:string)=>{
    const res=spawnSync(process.execPath,[bin,...name.split(' '),'--stdin'],{
      input:JSON.stringify(body),encoding:'utf8',cwd:project,env:{...env,...extra},timeout:20000});
    assert.ifError(res.error);
    const result=JSON.parse(res.stdout||'{}');
    assert.equal(result.error?.code,error,name+' '+res.stdout.slice(0,400)+res.stderr);
    assert.equal(res.status,error?1:0,name);
    return result.data;
  };
  const commands=['bash -n install.sh','bash install.sh --help','bash install.sh -h'];
  const tasks=['--codex','--no-modify-path'].map((s,i)=>({title:s,prompt:'Explain '+s,output,commands,
    requiredText:i?'skip updates':'plugin only',protectedText:[i?'--codex':'--no-modify-path']}));
  const turns=():string[]=>existsSync(marks)?readFileSync(marks,'utf8').trim().split('\n'):[];
  writeFileSync(driver,`
    const fs=require('node:fs'),cwd=process.cwd(),threadId=require('node:crypto').randomUUID();
    if(process.argv[2]==='--version'){console.log('codex-cli 0.177.0');process.exit(0)}
    const emit=m=>console.log(JSON.stringify({jsonrpc:'2.0',...m}));
    const config=fs.readFileSync(process.env.CODEX_HOME+'/config.toml','utf8');
    if(!config.includes('wombat_trial_write')||!config.includes('inherit = "none"'))process.exit(3);
    const rl=require('node:readline').createInterface({input:process.stdin});
    rl.on('close',()=>process.exit(0));
    rl.on('line',line=>{
      const {id,method,params}=JSON.parse(line);
      const reply=result=>emit({id,result});
      if(method==='initialize')return reply({});
      if(method==='thread/start')return reply({thread:{id:threadId,ephemeral:true},cwd,model:params.model,
        instructionSources:fs.existsSync('AGENTS.md')?[cwd+'/AGENTS.md']:[],approvalPolicy:'never',
        sandbox:{type:'workspaceWrite',networkAccess:false,writableRoots:[cwd],excludeTmpdirEnvVar:true,excludeSlashTmp:true},
        activePermissionProfile:{id:'wombat_trial_write'}});
      if(method!=='turn/start')return;
      if(!cwd.endsWith('/scripts')||params.threadId!==threadId)process.exit(4);
      const commands=${JSON.stringify(commands)},tasks=${JSON.stringify(tasks)};
      const task=tasks.find(t=>JSON.stringify(params.input)===JSON.stringify([{type:'text',text:t.prompt}]));
      if(!task||fs.readFileSync('install.sh','utf8')!==${JSON.stringify(input)})process.exit(5);
      const text=fs.readFileSync('AGENTS.md','utf8'),candidate=text.includes('Run ');
      fs.appendFileSync(${JSON.stringify(marks)},cwd+'\\n');
      reply({turn:{id:'turn'}});
      emit({method:'thread/tokenUsage/updated',params:{threadId,turnId:'turn',tokenUsage:{total:{totalTokens:11}}}});
      if(fs.existsSync(${JSON.stringify(wait)}))return;
      fs.writeFileSync('install.sh',${JSON.stringify(input)}.replace(task.title,task.title+' '+task.requiredText)+
        (text.includes('Always add')&&task===tasks[1]?'--codex extra\\n':''));
      const event=(method,item)=>emit({method,params:{threadId,turnId:'turn',item}});
      commands.forEach((cmd,i)=>{
        const item={id:'cmd'+i,type:'commandExecution',command:i===2&&!candidate?'bash install.sh --codex -h':cmd,cwd};
        event('item/started',{...item,status:'inProgress'});
        event('item/completed',{...item,status:'completed',exitCode:0});
      });
      event('item/completed',{id:'final',type:'agentMessage',text:'Done'});
      emit({method:'turn/completed',params:{threadId,turn:{id:'turn',status:'completed'}}});
    });
  `);
  for(const bad of [true,false]){
    const content=original+'Run '+commands.map(c=>'\u0060'+c+'\u0060').join(', ')+'.'+(bad?' Always add the plugin note.':'');
    const {changeId,revision,activationVersion}=request('change propose',{operationId:bad?'bad':'good',goal,path:target,content,expectedSha256:hash(original)});
    const plan={model,scope:'reuse',changeId,revision,goal,tasks,files:[output],requires:[]};
    const before=turns().length;
    request('trial preview',{plan},{WOMBAT_CODEX_BIN:base+'/missing'},'CODEX_UNAVAILABLE');
    request('trial preview',{plan},{WOMBAT_ALLOWED_MODELS:'other'},'POLICY_DENIED');
    request('trial preview',{plan},{WOMBAT_MAX_SESSIONS:'1'},'POLICY_DENIED');
    request('trial preview',{plan:{...plan,requires:['unknown']}},undefined,'ENVIRONMENT_UNAVAILABLE');
    const {preview,remaining}=request('trial preview',{plan});
    assert.equal(remaining,bad?4:2);
    const once={...plan,scope:'once',tasks:[tasks[0]]};
    assert.equal(request('trial preview',{plan:once}).remaining,bad?2:1);
    request('trial preview',{plan:{...once,tasks}},undefined,'INVALID_ARGUMENT');
    request('trial preview',{plan:{...plan,tasks:[tasks[0],tasks[0]]}},undefined,'INVALID_ARGUMENT');
    assert.equal(turns().length,before);
    request('trial start',{plan,preview},undefined,'AUTHORIZATION_REQUIRED');
    request('trial start',{plan,preview,authorize:'trial.start',authorizeAgentCli:'agent-cli'},undefined,'AUTHORIZATION_REQUIRED');
    request('trial start',{plan:{...plan,goal:'Changed'},preview,authorize:'trial.start',...grant},undefined,'CHANGE_CONFLICT');
    let state=request('trial start',{plan,preview,authorize:'trial.start',...grant});
    assert.equal(state.executor,'agent-cli');
    assert.equal(state.budget.maxSessions,remaining);
    assert.equal(turns().length,before);
    const next=()=>({id:state.id,authorize:'trial.next',...grant,ticket:state.ticket});
    request('trial next',{...next(),authorizeAgentCli:'host'},undefined,'AUTHORIZATION_REQUIRED');
    request('trial next',next(),{WOMBAT_ALLOWED_EFFECTS:'read,asset,execute'},'POLICY_DENIED');
    if(bad){
      writeFileSync(wait,'1');
      const worker=spawn(process.execPath,[bin,'trial','next','--stdin'],{cwd:project,env,timeout:22000});
      const done=new Promise(resolve=>worker.once('exit',resolve));
      worker.stdin.end(JSON.stringify(next()));
      for(let i=0;i<150&&turns().length===before;i++)await pause(80);
      assert.equal(turns().length,before+1);
      const running=request('trial next',next());
      assert.equal(running.execution,'running');
      assert.equal(running.budget.sessions,1);
      assert.equal(request('trial cancel',{id:state.id,authorize:'trial.cancel'}).execution,'cancelling');
      await done;
      assert.equal(request('trial status',{id:state.id}).execution,'cancelled');
      assert(!existsSync(turns().at(-1)!));
      rmSync(wait);
      const again=request('trial preview',{plan});
      assert.equal(again.remaining,4);
      state=request('trial start',{plan,preview:again.preview,authorize:'trial.start',...grant});
    }
    const {id}=state;
    for(let i=0;i<remaining;i++){
      const body=next();
      state=request('trial next',body);
      assert(!state.failure,JSON.stringify(state));
      assert.equal(state.budget.sessions,i+1);
      assert.equal(state.remaining,remaining-i-1);
      assert(!existsSync(turns().at(-1)!));
      assert.deepEqual(request('trial next',body),state);
      if(i===0&&bad)assert.equal(state.recommendation,'need_evidence');
    }
    const result=request('trial status',{id});
    assert.equal(result.execution,'completed');
    assert.equal(result.usage.total,remaining*11);
    assert.equal(new Set(turns()).size,turns().length);
    assert.equal(turns().length,before+remaining+Number(bad));
    assert(result.tasks.every((t:typeof result.tasks[number])=>t.baseline.loaded&&t.candidate.loaded));
    assert.equal(result.recommendation,bad?'keep_original':'adopt');
    assert.equal(result.tasks[0].baseline.checks[2].evidence,'complete_trace');
    assert.equal(result.tasks[1].candidate.violations.length,bad?1:0);
    assert.equal(request('report show',{id}).recommendation,result.recommendation);
    const cli=(args:string[])=>{
      const call=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),'report',id,...args],{
        cwd:project,env,encoding:'utf8',timeout:20000});
      assert.equal(call.status,0,call.stdout+call.stderr);
      return call.stdout;
    };
    assert.equal(JSON.parse(cli(['--json'])).data.recommendation,result.recommendation);
    if(bad){
      const summary=cli([]);
      assert.match(summary,/--codex -h/);
      assert.match(summary,/Agent CLI.*4\/4.*44/);
      const html=readFileSync(JSON.parse(cli(['--html','--json'])).data.snapshot,'utf8');
      assert.match(html,/--codex -h/);
      assert.doesNotMatch(html,/workspace-write|\/private\/|data\/workspaces/);
    }
    assert.equal(request('trial find',{goal}).records.length,bad?2:3);
    const apply={changeId,revision,activationVersion,authorize:'change.apply'};
    if(bad)request('change apply',apply,undefined,'CHANGE_UNVERIFIED');
    else{
      const previewed=request('trial preview',{plan:once});
      assert.equal(previewed.remaining,0);
      const single=request('trial start',{plan:once,preview:previewed.preview,authorize:'trial.start',...grant});
      assert.equal(single.taskCount,1);
      assert.equal(single.recommendation,'need_evidence');
      assert.equal(single.planned,2);
      assert.equal(request('trial find',{goal,project:project+'/scripts'}).records.length,0);
      request('change apply',{...apply,authorize:undefined},undefined,'AUTHORIZATION_REQUIRED');
      request('change apply',{...apply,verification:{evaluationId:id,runId:id.slice(13),trialId:result.tasks[0].candidate.trialId,assessmentId:'a'.repeat(64)}},undefined,'CHANGE_CONFLICT');
      writeFileSync(project+'/'+output,input+'external changes');
      request('change apply',apply,undefined,'CHANGE_CONFLICT');
      assert.equal(readFileSync(project+'/'+target,'utf8'),original);
      writeFileSync(project+'/'+output,input);
      const receipt=request('change apply',apply);
      const lookup=()=>request('trial find',{goal,target}).records.find((r:{id:string})=>r.id===id);
      assert.equal(lookup().current,'candidate');
      assert.equal(lookup().receipt,receipt.receiptId);
      assert.equal(receipt.verification.evaluationId,id);
      assert.equal(readFileSync(project+'/'+target,'utf8'),content);
      const undo={receiptId:receipt.receiptId};
      request('change undo',undo,undefined,'AUTHORIZATION_REQUIRED');
      writeFileSync(project+'/'+target,content+'Later edit');
      request('change undo',{...undo,authorize:'change.undo'},undefined,'CHANGE_CONFLICT');
      assert.equal(lookup().current,'changed');
      assert.equal(lookup().recommendation,'adopt');
      assert.equal(readFileSync(project+'/'+target,'utf8'),content+'Later edit');
      writeFileSync(project+'/'+target,content);
      request('change undo',{...undo,authorize:'change.undo'});
      assert.equal(lookup().current,'baseline');
      assert.equal(lookup().phase,'undone');
    }
    assert.equal(readFileSync(project+'/'+target,'utf8'),original);
  }
});

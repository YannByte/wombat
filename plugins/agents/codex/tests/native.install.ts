import {installCodex} from '../native/delivery.ts';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {isolationConfig,isolationOptions,isolatedVersion,prepareIsolation,skillProbeProfile} from '../src/isolated-session.js';
import {runCodex} from '../src/process.js';
import {codexSkills} from '../src/skill-probe.js';

// Local plugin installation only. No turn/start, user configuration or real project.
const source=realpathSync(process.argv.filter(a=>a!=='--')[2]);
const temp=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-native-install-')));
const home=path.join(temp,'profile'),cwd=path.join(temp,"项目 A's workspace");
const signal=AbortSignal.timeout(180000);
try{
  mkdirSync(home);mkdirSync(cwd);
  const text='Run `pnpm run missing`.\n';
  const target=path.join(cwd,'AGENTS.md');
  writeFileSync(target,text);
  writeFileSync(path.join(cwd,'package.json'),'{"scripts":{"test":"true"}}');
  const config=isolationConfig(skillProbeProfile,'read').replace('plugins = false','plugins = true');
  prepareIsolation(home,config);
  const opts=isolationOptions(home,cwd);
  const plugin=(...args:string[])=>runCodex(['plugin',...args],{signal},opts);
  const installed=realpathSync(await installCodex(source,args=>runCodex(args,{signal},opts)));
  assert(installed.startsWith(home+'/plugins/cache/'));
  const discovery=await codexSkills.list(home,cwd,signal);
  const entry=discovery.skills.find(s=>s.enabled&&s.path===path.join(installed,'skills/wombat/SKILL.md'));
  assert(entry);
  const bin=path.resolve(path.dirname(entry.path),'../../bin/wombat-native');
  const env={HOME:home,CODEX_HOME:home,PATH:'/usr/bin:/bin',WOMBAT_DATA_HOME:path.join(temp,'data'),
    WOMBAT_ALLOWED_EFFECTS:'read,asset,write'};
  function run(command:string,body?:object,error?:string){
    const child=spawnSync(bin,[...command.split(' '),...body?['--stdin']:[]],{
      cwd,env,input:JSON.stringify(body),encoding:'utf8',maxBuffer:5*1024*1024,timeout:15000});
    assert.ifError(child.error);
    assert.equal(child.status,error?1:0,command+' '+child.stdout.slice(0,512)+child.stderr.slice(-512));
    const response=JSON.parse(child.stdout);
    assert.equal(response.protocol,1);
    assert.equal(response.error?.code,error,command);
    return response.data;
  }
  const capabilities=run('capabilities');
  assert.equal(capabilities.version,JSON.parse(readFileSync(path.join(installed,'runtime.json'),'utf8')).version);
  assert(capabilities.unavailable.some((op:{name:string})=>op.name==='evaluation run'));
  assert(!capabilities.operations.some((op:{name:string})=>op.name==='evaluation run'));
  const exposed=new Map(capabilities.operations.map(({name,authorization}:{name:string;authorization?:string})=>[name,authorization]));
  for(const name of ['task resolve','diagnosis preview','evaluation preview','report show','suite diff','lesson query'])
    assert(exposed.has(name),name);
  for(const name of ['change reselect','case refresh','case update','case archive','lesson suspend','lesson holdout'])
    assert.equal(exposed.get(name),name.replace(' ','.'),name);
  for(const name of ['diagnosis analyze','case export','case draft','improvement suggest','reflection create',
    'evaluation rerun','evaluation rescore'])assert(!exposed.has(name),name);
  run('evaluation run',{authorize:'evaluation.run'},'POLICY_DENIED');
  run('diagnosis collect',{history:'7d'},'INVALID_ARGUMENT');
  run('diagnosis collect',{action:'agent_list'},'INVALID_ARGUMENT');
  run('diagnosis history',{history:'7d'},'AUTHORIZATION_REQUIRED');
  run('evaluation run',{},'AUTHORIZATION_REQUIRED');
  run('native diagnose',undefined,'CAPABILITY_UNAVAILABLE');
  const diagnosis=run('diagnosis collect',{rules:['workflow.entry']});
  assert.equal(diagnosis.history.status,'not_requested');
  assert.equal(diagnosis.analysis.sessions,0);
  assert.equal(diagnosis.issues.length,1);
  const ref={diagnosisId:diagnosis.diagnosisId,issueId:diagnosis.issues[0].id};
  run('diagnosis show',ref);
  const sessions=path.join(home,'sessions');
  mkdirSync(sessions,{recursive:true});
  const record=path.join(sessions,'fixture.jsonl');
  const rows=[
    {type:'session_meta',payload:{id:'fixture',cwd}},
    {type:'event_msg',payload:{type:'task_started',turn_id:'turn'}},
    {type:'event_msg',payload:{type:'user_message',message:'Run tests'}},
    {type:'response_item',payload:{type:'function_call',call_id:'fixture',name:'exec_command',arguments:'{"cmd":"npm test"}'}},
    {type:'event_msg',payload:{type:'exec_command_end',call_id:'fixture',exit_code:1}},
    {type:'event_msg',timestamp:new Date(Date.now()-60000).toISOString(),payload:{type:'task_complete',turn_id:'turn'}}
  ];
  writeFileSync(record,rows.map(r=>JSON.stringify(r)).join('\n'));
  const selected=run('diagnosis history',{authorize:'history.read',sourceRefs:['fixture.jsonl']});
  assert.equal(selected.analysis.sessions,0);
  const task={authorize:'history.read',diagnosisId:selected.diagnosisId,execution:selected.history.tasks[0].execution};
  const role=run('diagnosis prepare',task).handoff;
  assert.equal(role.role,'diagnoser');
  function respond({handoffId,role,inputSha256,contractSha256,evidence}:typeof handoff.handoff,result:unknown){
    return {handoffId,role,inputSha256,contractSha256,evidence:[evidence[0]],actor:'current',inheritance:'unknown',gaps:[],result};
  }
  const reply={...respond(role,{diagnoses:[],gaps:[]}),actor:'subagent',inheritance:'fresh',delegation:'authorized'};
  const attribution={...task,reply};
  run('diagnosis submit',{...task,reply:{...reply,delegation:undefined}},'AUTHORIZATION_REQUIRED');
  run('diagnosis submit',{...task,reply:{...reply,role:'trace'}},'CHANGE_CONFLICT');
  run('diagnosis submit',{...task,reply:{...reply,evidence:['bogus']}},'INVALID_ARGUMENT');
  run('diagnosis submit',{...task,reply:respond(role,{diagnoses:[{evidence:['bogus']}],gaps:[]})},'INVALID_ARGUMENT');
  const reviewed=run('diagnosis submit',attribution).review;
  assert.equal(reviewed.details.length,1);
  assert.equal(reviewed.independent,false);
  assert.equal(reviewed.actor,'subagent');
  assert.equal(reviewed.inheritance,'fresh');
  run('diagnosis submit',{...task,reply:{...reply,inheritance:'inherited'}},'INVALID_ARGUMENT');
  run('diagnosis submit',{...task,reply:{...reply,gaps:['changed']}},'CHANGE_CONFLICT');
  run('exploration start',{},'AUTHORIZATION_REQUIRED');
  run('exploration resume',{},'AUTHORIZATION_REQUIRED');
  assert.deepEqual(run('diagnosis submit',attribution).review,reviewed);
  assert.deepEqual(run('diagnosis prepare',task).review,reviewed);
  writeFileSync(record,readFileSync(record,'utf8').replace('npm test','npm run build'));
  run('diagnosis submit',attribution,'CHECK_CONFLICT');
  const draft={operationId:'fixture',path:'AGENTS.md',content:'Run `pnpm run test`.\n',goal:'Repair test instructions',
    expectedSha256:createHash('sha256').update(text).digest('hex')};
  const {changeId,revision,activationVersion}=run('change propose',draft);
  assert.equal(run('change propose',draft).revision,revision);
  const review=run('change review',{changeId,revision});
  assert.equal(review.revision,revision);
  assert.equal(review.status,'proposed');
  const apply={changeId,revision,activationVersion,reviewedTreeSha256:review.treeSha256};
  const correction={source:{path:'AGENTS.md',line:1}};
  const reflection=run('reflection prepare',correction).handoff;
  assert.equal(reflection.role,'reflector');
  assert.deepEqual(run('reflection prepare',correction).handoff,reflection);
  const reflectionReply={...correction,reply:respond(reflection,{noEntry:'No repeated behavior confirmed.'})};
  const savedReflection=run('reflection submit',reflectionReply);
  assert.equal(savedReflection.origin,'current');
  assert.equal(savedReflection.hostReview.actor,'current');
  assert.equal(run('reflection submit',reflectionReply).reflectionId,savedReflection.reflectionId);
  assert.deepEqual(run('reflection review',{reflectionId:savedReflection.reflectionId}),savedReflection);
  const prepare={target:'AGENTS.md',goal:'Repair test instructions',preserve:'Keep test coverage',requestId:'synthetic'};
  run('improvement prepare',{...prepare,improverSource:'isolated'},'INVALID_ARGUMENT');
  run('improvement prepare',{...prepare,paths:['AGENTS.md'],issue:{diagnosisId:selected.diagnosisId,issueId:selected.issues[0].id}},'AUTHORIZATION_REQUIRED');
  const handoff=run('improvement prepare',prepare);
  assert.equal(handoff.status,'awaiting_proposal');
  assert.equal(handoff.runState,undefined);
  const {explorationId,segmentId,handoff:{handoffId,inputPath,contractPath,contractSha256}}=handoff;
  assert.equal(run('improvement prepare',prepare).handoff.handoffId,handoffId);
  assert.equal(createHash('sha256').update(readFileSync(contractPath)).digest('hex'),contractSha256);
  const {data}=JSON.parse(readFileSync(inputPath,'utf8'));
  const result={content:'Run `pnpm run test` before delivery.',hypothesis:'Correct script',scope:'Testing',
    counterexample:'Missing test script',evidence:data.evidence[0].id};
  const submit={explorationId,segmentId,reply:respond(handoff.handoff,result)};
  run('improvement submit',{...submit,reply:{...submit.reply,handoffId:'0'.repeat(64)}},'CHANGE_CONFLICT');
  run('improvement submit',{...submit,reply:respond(handoff.handoff,{...result,evidence:'bogus'})},'INVALID_ARGUMENT');
  const done=run('improvement submit',submit);
  assert.equal(done.candidates.length,1);
  assert.equal(done.hostReview.host.actor,'current');
  const status=run('improvement status',{explorationId,includeUsage:true});
  assert.deepEqual(status.hostReview,done.hostReview);
  assert(!('runState' in status||'tokenUsage' in status||'budget' in status));
  assert.deepEqual(run('improvement submit',submit).candidates,done.candidates);
  run('improvement submit',{...submit,reply:respond(handoff.handoff,{...result,content:'different'})},'CHANGE_CONFLICT');
  run('change apply',apply,'AUTHORIZATION_REQUIRED');
  run('change undo',{authorize:'change.apply'},'AUTHORIZATION_REQUIRED');
  assert.equal(readFileSync(target,'utf8'),text);
  const cli=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),'change','review','--change-id',changeId,
    '--revision',revision,'--project',cwd,'--json'],{cwd,env,timeout:15000,encoding:'utf8'});
  assert.equal(cli.status,0,cli.stdout.slice(0,500));
  const cliResult=JSON.parse(cli.stdout);
  assert.equal((cliResult.data??cliResult).treeSha256,review.treeSha256);
  const guide=path.join(path.dirname(entry.path),'references/diagnose.md');
  const originalGuide=readFileSync(guide);
  renameSync(guide,guide+'.backup');
  run('capabilities',undefined,'DAMAGED_GUIDANCE');
  writeFileSync(guide,'unexpected replacement');
  run('diagnosis collect',undefined,'DAMAGED_GUIDANCE');
  writeFileSync(guide,originalGuide);
  const runtime=path.join(installed,'runtime.json');
  const saved=readFileSync(runtime,'utf8');
  writeFileSync(runtime,JSON.stringify({...JSON.parse(saved),protocol:99}));
  run('capabilities',undefined,'INCOMPATIBLE_RUNTIME');
  writeFileSync(runtime,'{');
  run('capabilities',undefined,'DAMAGED_RUNTIME');
  writeFileSync(runtime,saved);
  const node=path.join(installed,'bin/node');
  renameSync(node,node+'.missing');
  run('capabilities',undefined,'MISSING_RUNTIME');
  renameSync(node+'.missing',node);
  chmodSync(node,0o644);
  run('capabilities',undefined,'RUNTIME_PERMISSION');
  chmodSync(node,0o755);
  assert.equal(run('capabilities').version,capabilities.version);
  const configuration=path.join(home,'config.toml');
  const enabled=readFileSync(configuration,'utf8');
  writeFileSync(configuration,enabled.replace(/(\[plugins\."wombat@wombat-local"\]\s*enabled = )true/,'$1false'));
  const disabled=await codexSkills.list(home,cwd,signal);
  assert(!disabled.skills.some(s=>s.enabled&&s.path===entry.path));
  writeFileSync(configuration,enabled);
  const custom=path.join(home,'skills/wombat');
  mkdirSync(custom,{recursive:true});
  const userFile=path.join(custom,'SKILL.md');
  const original='---\nname: wombat\ndescription: User content\n---\nUser content\n';
  writeFileSync(userFile,original);
  const both=await codexSkills.list(home,cwd,signal);
  assert(both.skills.some(s=>s.name==='wombat'&&s.path===userFile));
  assert(both.skills.some(s=>s.name===entry.name&&s.path===entry.path));
  await plugin('remove','wombat@wombat-local');
  assert(!existsSync(bin));
  assert.equal(readFileSync(userFile,'utf8'),original);
  assert(existsSync(path.join(source,'plugins/wombat/bin/wombat-native')));
  console.log(JSON.stringify({codex:await isolatedVersion(home,cwd,signal),entry:entry.name,version:capabilities.version,
    operations:capabilities.operations.length,issues:diagnosis.issues.length,history:diagnosis.history.status,
    sessions:diagnosis.analysis.sessions,change:review.status,uninstalled:true}));
}finally{rmSync(temp,{recursive:true,force:true});}

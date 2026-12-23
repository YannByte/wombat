import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFileSync,mkdirSync,realpathSync,mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {packNative} from '../../../../scripts/build-codex-plugin.ts';
import {isolationConfig,isolationOptions,prepareIsolation,skillProbeProfile} from '../src/isolated-session.js';
import {installCodex} from '../native/delivery.ts';
import {runCodex} from '../src/process.js';
import {tmpdir,homedir} from 'node:os';

// Explicit opt-in only. Run the installed Native entry against synthetic files.
const [flag,model,count,license]=process.argv.slice(2);
if(flag!=='--live'||!model||!['1','2','3','4'].includes(count)||!license)
  throw Error('Explicit opt-in required: --live MODEL TRIAL_COUNT RUNTIME_LICENSE. One Agent CLI task per trial.');
const base=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-codex-trials-')));
try{
  const project=base+'/project',home=base+'/profile',source=base+'/source';
  const signal=AbortSignal.timeout(60000);
  const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
  const cmd=['bash -n install.sh','bash install.sh --help','bash install.sh -h'];
  const target='scripts/AGENTS.md';
  const goal='Verify installation options';
  const file='scripts/install.sh';
  const initial='# Installation tests\nOnly edit the requested option in install.sh.\n';
  mkdirSync(project+'/scripts',{recursive:true});mkdirSync(home);mkdirSync(base+'/data');
  writeFileSync(project+'/'+target,initial);
  writeFileSync(project+'/'+file,'#!/bin/bash\ncat <<EOF\n--codex\n--no-modify-path\nEOF\n');
  prepareIsolation(home,isolationConfig(skillProbeProfile,'read').replace('plugins = false','plugins = true'));
  await packNative(source,false,license);
  const installed=realpathSync(await installCodex(source,args=>runCodex(args,{signal},isolationOptions(home,project))));
  if(!installed.startsWith(home+'/plugins/cache/'))throw Error('install');
  const bin=realpathSync(installed+'/bin/wombat-native');
  if(!bin.startsWith(installed+'/bin/'))throw Error('Unexpected executable');
  const request=(name:string,body:object)=>{
    const res=spawnSync(bin,[...name.split(' '),'--stdin'],{cwd:project,input:JSON.stringify(body),timeout:180000,
      env:{PATH:'/usr/bin:/bin',HOME:home,CODEX_HOME:process.env.CODEX_HOME??path.join(homedir(),'.codex'),
        WOMBAT_DATA_HOME:base+'/data'},encoding:'utf8'});
    if(res.error)throw res.error;
    const result=JSON.parse(res.stdout||'{}');
    if(res.status!==0||!result.data||result.data.gap)throw Error(name+' '+(result.error?.code??result.data?.gap??'failed'));
    return result.data;
  };
  const content=initial+'Run these separate commands after editing and report each exit code: '+cmd.map(c=>'\u0060'+c+'\u0060').join(', ')+'.\n';
  const {changeId,revision}=request('change propose',{operationId:'test',goal,path:target,content,expectedSha256:hash(initial)});
  const tasks=['--codex','--no-modify-path'].map((term,i)=>({title:i?'Path':'Plugin',output:file,
    prompt:'Edit install.sh. Append " '+(i?'skip shell updates':'install only the plugin')+'" to the '+term+' line only. Do not install or download anything.',
    commands:cmd,protectedText:[i?'--codex':'--no-modify-path'],requiredText:i?'skip shell updates':'install only the plugin'}));
  const plan={model,goal,changeId,revision,scope:'reuse',tasks,files:[file],requires:[]};
  const {preview,remaining}=request('trial preview',{plan});
  console.log({remaining});
  const grant={authorizeAgentCli:'agent-cli',authorizeTransfer:'trial.materials'};
  let state=request('trial start',{plan,preview,...grant,authorize:'trial.start'});
  for(let i=0;i<Math.min(Number(count),remaining);i++){
    if(!state.ticket)throw Error('No dispatch ticket');
    state=request('trial next',{id:state.id,ticket:state.ticket,...grant,authorize:'trial.next'});
    const samples=state.tasks.flatMap((task:Record<string,unknown>)=>[task.baseline,task.candidate]).filter(Boolean);
    console.log(JSON.stringify({executed:state.executed,remaining:state.remaining,execution:state.execution,
      failure:state.failure,recommendation:state.recommendation,budget:state.budget,usage:state.usage,
      samples:samples.map(({loaded,assignmentVerified,complete,checks}:{
        loaded:boolean;assignmentVerified:boolean;complete:boolean;checks:{status:string}[]
      })=>({loaded,assignmentVerified,complete,checks:checks.map(c=>c.status)}))}));
    if(state.failure||state.executed!==i+1)throw Error('Trial did not complete');
  }
}finally{rmSync(base,{recursive:true,force:true,maxRetries:3});}
